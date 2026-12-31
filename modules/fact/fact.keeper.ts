import 'server-only';
import { Not, type EntityManager } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { Delivery } from '@/modules/channel/entities/Delivery';
import ChannelService from '@/modules/channel/channel.service';
import { fetchThroughFetcher, probeThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { failed, FINE, pauseAfter } from '@/modules/page/page.decide';
import { report } from '@/modules/page/page.keeper';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import type { Verdict } from '@/modules/watch/watch.decide';
import type { CheckReason } from '@/modules/watch/watch.types';
import { daysLeft, endOf, judgeBeat, judgeRecords, judgeTcp, warningOf, type Ends } from './fact.decide';
import FactMessages from './fact.messages';
import { lookAtMail } from './fact.mail';
import { registrationOf } from './fact.rdap';
import { FactMemorySchema, type FactMemory, type FactSettings } from './fact.types';

/** What a check of one of these found. `verdict` null: nothing can be said, and `unknown` tells why. */
export type FactLook = {
  verdict: Verdict | null;
  unknown?: { reason: CheckReason; detail: string | null };
  ms: number | null;
  address?: string | null;
  /** Of what has an end. */
  ends?: Ends | null;
  /** Instead of the regular time. */
  nextAt?: Date;
  againSeconds?: number | null;
  apply?: (manager: EntityManager) => Promise<void>;
  /** What was found, in a few words, for a trial. */
  shown: string[];
};

export async function lookAtFact(kind: Watch['watchKind'], fact: FactSettings, stopped?: AbortSignal): Promise<FactLook & { records?: string[] }> {
  const { host, port, recordType, greeting } = fact;
  if (kind === 'TCP') {
    const answer = await probeThroughFetcher({ kind: 'TCP', host, port, isGreeted: greeting !== '' }, stopped);
    return { verdict: judgeTcp(answer, fact), ms: answer.ms, address: answer.address, shown: answer.greeting ? [answer.greeting] : [] };
  }
  if (kind === 'CERTIFICATE') {
    const { failure, ms, address, certificate } = await probeThroughFetcher({ kind: 'TLS', host, port }, stopped);
    const ends = endOf(certificate);
    return { verdict: failure ? failed(failure.reason, failure.detail) : FINE, ms, address, ends, shown: certificate ? [`${certificate.name}, by ${certificate.issuer}`, `Ends on ${certificate.endsAt.slice(0, 10)}`] : [] };
  }
  if (kind === 'DNS') {
    const { failure, ms, records } = await probeThroughFetcher({ kind: 'DNS', host, type: recordType }, stopped);
    return { verdict: failure ? failed(failure.reason, failure.detail) : judgeRecords(records ?? [], fact), ms, records: records ?? undefined, shown: records ?? [] };
  }
  const begin = Date.now();
  if (kind === 'MAIL') {
    const { problems, notes, unknown } = await lookAtMail(host, fact.selectors ?? [], fact.expected, (name, type) => probeThroughFetcher({ kind: 'DNS', host: name, type }, stopped));
    const shown = [...notes, ...unknown.map((what) => `Not known: ${what}`)];
    // What is wrong for sure counts, also if something else could not be asked.
    if (problems.length > 0) return { verdict: failed('MAIL', problems.join('. ').slice(0, 1_000)), ms: Date.now() - begin, shown };
    return unknown.some((what) => !what.startsWith('blocklists')) ? { verdict: null, unknown: { reason: 'NO_ANSWER', detail: `Nobody answered about: ${unknown.join(', ')}` }, ms: Date.now() - begin, shown } : { verdict: FINE, ms: Date.now() - begin, shown };
  }
  const found = await registrationOf(host, (order) => fetchThroughFetcher(order, stopped));
  const ms = Date.now() - begin;
  switch (found.kind) {
    case 'ENDS': return { verdict: found.at.getTime() > Date.now() ? FINE : failed('NAME_ENDED', `The registration ended on ${found.at.toISOString().slice(0, 10)}`), ms, ends: { at: found.at, startsAt: null }, shown: [`Ends on ${found.at.toISOString().slice(0, 10)}`] };
    case 'GONE': return { verdict: failed('NAME_ENDED', 'The registry does not know this name (any more)'), ms, shown: [] };
    case 'UNKNOWN': return { verdict: null, unknown: { reason: 'NO_END', detail: found.detail }, ms, shown: [] };
    // The registry is not our site: that it is away says nothing about the name.
    case 'FAILED': return { verdict: null, unknown: { reason: 'NO_END', detail: `The registry did not answer properly (${found.answer.failure?.detail ?? `status ${found.answer.status}`})` }, ms, againSeconds: pauseAfter(found.answer, new Date()) ?? 3_600, shown: [] };
  }
}

const isSame = (a: string[] | null, b: string[]): boolean => a !== null && a.length === b.length && a.every((one, index) => one === b[index]);

export async function digestFact(watch: Watch, now: Date, plannedAt: Date, lateMs: number, stopped: AbortSignal): Promise<FactLook> {
  const fact = watch.fact!;
  const { watchId } = watch;
  const memory = FactMemorySchema.parse(watch.factMemory ?? {});
  const remember = (change: Partial<FactMemory>) => async (manager: EntityManager): Promise<void> => { await manager.update(Watch, { watchId }, { factMemory: { ...memory, ...change } }); };
  if (watch.watchKind === 'HEARTBEAT') {
    const { verdict, nextAt } = judgeBeat({ ...memory, since: memory.since ?? watch.stateSince.toISOString() }, watch, fact.graceSeconds, now);
    // Whoever was away himself cannot say that nobody called. The job gets its whole time again.
    if (verdict?.reason === 'JOB_MISSING' && watch.watchState !== 'DOWN' && now.getTime() - plannedAt.getTime() > lateMs) {
      const since = now.toISOString();
      return { verdict: null, unknown: { reason: 'WATCHER_AWAY', detail: 'The watcher was away when the job should have called.' }, ms: null, nextAt: judgeBeat({ ...memory, since }, watch, fact.graceSeconds, now).nextAt, apply: remember({ since }), shown: [] };
    }
    return { verdict, unknown: { reason: 'NO_BEAT', detail: 'It counts from its first call, or when that does not come in time.' }, ms: memory.runMs, nextAt, shown: [] };
  }
  const look = await lookAtFact(watch.watchKind, fact, stopped);
  if (watch.watchKind !== 'DNS' || fact.expected.length > 0 || !look.records || look.verdict?.result !== 'OK') return look;
  const { records } = look;
  if (memory.records === null) return { ...look, apply: remember({ records, pending: null }) };
  if (isSame(memory.records, records)) return { ...look, apply: remember({ pending: null }) };
  // One name server may still have the old answer, so the same is wanted twice.
  if (!isSame(memory.pending, records)) return { ...look, againSeconds: 60, apply: remember({ pending: records }) };
  const [added, removed] = [records.filter((one) => !memory.records!.includes(one)), memory.records.filter((one) => !records.includes(one))];
  return {
    ...look, apply: async (manager) => {
      await remember({ records, pending: null })(manager);
      await report(manager, watch, { addedText: added.join('\n').slice(0, 2_000), removedText: removed.join('\n').slice(0, 2_000), addedWords: added.length, removedWords: removed.length, summary: `other ${fact.recordType} records` }, 'NOW', { rule: 'ANY', ruleText: '' }, now);
    },
  };
}

/** Writes down when something ends, and tells it in time: once per warning, and not again for each watch of the same server. */
export async function tellEnding(manager: EntityManager, watch: Watch, ends: Ends, now: Date): Promise<void> {
  const { watchId, host } = watch;
  const before = watch.endsAt?.getTime() === ends.at.getTime() ? watch.warnedDays : null;
  const due = warningOf(ends, now);
  await manager.update(Watch, { watchId }, { endsAt: ends.at, warnedDays: due === null ? before : Math.min(due, before ?? due) });
  if (due === null || (before !== null && before <= due)) return;
  const others = await manager.findBy(Watch, { watchId: Not(watchId), host, endsAt: ends.at });
  if (others.some(({ warnedDays }) => warnedDays !== null && warnedDays <= due)) return;
  const link = `${serverEnv().PANEL_URL.replace(/\/$/, '')}/watches/${watchId}`;
  // A server that shows another certificate at every look would write a mail at every look.
  if (before === null && watch.endsAt && await manager.createQueryBuilder(Delivery, 'd').where(`d."deliveryKind" = 'ENDING' AND d."createdAt" > :since AND d."data"->'ending'->>'panel' = :link`, { since: new Date(now.getTime() - 86_400_000), link }).getExists()) return;
  const { name: siteName } = await manager.findOneByOrFail(Site, { siteId: watch.siteId });
  const channels = (await ChannelService.forWatches(manager, [watchId])).map(({ channel }) => channel);
  await ChannelService.queue(manager, channels, FactMessages.ending({ siteName, host, isName: watch.watchKind === 'DOMAIN', at: ends.at, days: daysLeft(ends.at, now) }, link), null, now);
}
