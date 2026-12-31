import 'server-only';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { parseExpression } from 'cron-parser';
import { In, type EntityManager } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import ChannelService from '@/modules/channel/channel.service';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import type { Verdict } from '@/modules/watch/watch.decide';
import { excerptOf, hashOf, isWanted, judgePage, MOST_LOOKS, sharedLines, withPicture } from './page.decide';
import { PageChange } from './entities/PageChange';
import { PageSnapshot } from './entities/PageSnapshot';
import PageMessages from './page.messages';
import { PatternError, withoutNoise } from './page.noise';
import { PageMemorySchema, type PageMemory, type PageSettings, type PageTell } from './page.types';

/** A page that was loaded by half, or a test with some of the visitors, looks different a minute later. */
export const CONFIRM_SECONDS = 60;
const KEEP_SNAPSHOTS = 50;
const KEEP_CHANGES_DAYS = 365;

export const linkOf = (path: string): string => `${serverEnv().PANEL_URL.replace(/\/$/, '')}${path}`;
export const packed = (lines: string[]): Promise<Buffer> => promisify(gzip)(lines.join('\n'));
/** The lines of a text that is kept, or null if it is not there any more. */
export async function snapshotLines(snapshotId: string | null): Promise<string[] | null> {
  const row = snapshotId && await (await systemRepository(PageSnapshot)).findOneBy({ snapshotId });
  return row ? (await promisify(gunzip)(row.text)).toString('utf8').split('\n') : null;
}

/** What a look at a page means. `apply` writes it down, in the transaction that also stores the check. */
export type Outcome = { verdict: Verdict; againSeconds: number | null; apply: (manager: EntityManager) => Promise<void> };

export async function keepSnapshot(manager: EntityManager, watchId: string, text: Buffer, takenAt: Date, shot: string | null = null): Promise<string> {
  const snapshotId = randomUUID();
  await manager.insert(PageSnapshot, { snapshotId, watchId, takenAt, text, shot: shot === null ? null : Buffer.from(shot, 'base64') });
  return snapshotId;
}

type Found = Pick<PageChange, 'addedText' | 'removedText' | 'addedWords' | 'removedWords'> & Partial<Pick<PageChange, 'beforeId' | 'afterId' | 'summary'>>;
/** Into the inbox, and as a message if it is wanted at once. */
export async function report(manager: EntityManager, watch: Watch, found: Found, tell: PageTell, rule: Pick<PageSettings, 'rule' | 'ruleText'>, now: Date): Promise<void> {
  const change = { changeId: randomUUID(), watchId: watch.watchId, foundAt: now, beforeId: null, afterId: null, summary: null, toldAt: tell === 'NOW' ? now : null, ...found };
  await manager.insert(PageChange, change);
  if (tell !== 'NOW') return;
  const { name: siteName } = await manager.findOneByOrFail(Site, { siteId: watch.siteId });
  const channels = (await ChannelService.forWatches(manager, [watch.watchId])).map(({ channel }) => channel);
  await ChannelService.queue(manager, channels, PageMessages.changed({ ...change, siteName, watchName: watch.name, url: watch.url }, rule, linkOf(`/changes/${change.changeId}`)), null, now);
}

/** The newest ones stay, and those of changes that the owner keeps. */
export async function tidySnapshots(manager: EntityManager, watchId: string, baseId: string): Promise<void> {
  await manager.query(
    `DELETE FROM "page_snapshot" s WHERE "watchId" = $1 AND "snapshotId" <> $2 AND NOT EXISTS (SELECT 1 FROM "page_change" c WHERE c."isKept" AND s."snapshotId" IN (c."beforeId", c."afterId"))
     AND "snapshotId" NOT IN (SELECT "snapshotId" FROM "page_snapshot" WHERE "watchId" = $1 ORDER BY "takenAt" DESC LIMIT $3)`, [watchId, baseId, KEEP_SNAPSHOTS]);
}

/** Everything that takes time is done here, outside of a transaction. */
export async function digest(watch: Watch, received: FetchAnswer, now: Date): Promise<Outcome> {
  const { watchId } = watch;
  const settings = watch.page!;
  const memory = PageMemorySchema.parse(watch.pageMemory ?? {});
  const { answer, prints } = withPicture(received, settings.browser, memory.prints);
  const base = await snapshotLines(memory.baseId);
  const verdict = judgePage(answer, settings, base);
  const nothing = async (): Promise<void> => undefined;
  if (verdict.result === 'FAILED' || (answer.status === 304 && base)) return { verdict, againSeconds: null, apply: nothing };
  const lines = answer.page?.lines ?? [];

  const remember = (manager: EntityManager, change: Partial<PageMemory>) => manager.update(Watch, { watchId }, { pageMemory: { ...memory, prints, ...change } });
  const forget = async (manager: EntityManager): Promise<void> => { if (memory.pendingId) await manager.delete(PageSnapshot, { snapshotId: memory.pendingId }); };
  const keep = (manager: EntityManager, text: Buffer): Promise<string> => keepSnapshot(manager, watchId, text, now, answer.shot);
  /** With these the other side can say next time that nothing changed. */
  const marks = { etag: answer.headers.etag ?? null, lastModified: answer.headers['last-modified'] ?? null };
  const calm = { pendingId: null, looks: 0 };

  let clean: string[], cleanBase: string[] | null, cleanPending: string[] | null;
  const pending = await snapshotLines(memory.pendingId);
  try {
    [clean, cleanBase, cleanPending] = [withoutNoise(lines, settings.ignore), base && withoutNoise(base, settings.ignore), pending && withoutNoise(pending, settings.ignore)];
  } catch (error) {
    if (!(error instanceof PatternError)) throw error;
    return { verdict: { result: 'FAILED', reason: 'PATTERN', detail: error.message }, againSeconds: null, apply: nothing };
  }
  const hash = hashOf(clean);
  if (base && (hash === memory.settledHash || hash === hashOf(cleanBase!))) {
    return { verdict, againSeconds: null, apply: async (manager) => { await forget(manager); await remember(manager, { ...calm, ...marks, settledHash: hash }); } };
  }

  const isSame = cleanPending !== null && hashOf(cleanPending) === hash;
  if (!isSame && (!cleanPending || memory.looks + 1 < MOST_LOOKS)) {
    const text = await packed(lines);
    return { verdict, againSeconds: CONFIRM_SECONDS, apply: async (manager) => { await forget(manager); await remember(manager, { pendingId: await keep(manager, text), looks: memory.looks + 1 }); } };
  }

  // The same twice; or different at every look, and then only what stays counts.
  const [settled, cleanSettled] = isSame ? [lines, clean] : ((shared) => [shared, shared])(sharedLines(cleanPending!, clean));
  const settledHash = hashOf(cleanSettled);
  const done = { ...calm, ...(isSame ? marks : { etag: null, lastModified: null }), settledHash };
  const text = await packed(settled);
  if (!cleanBase) return { verdict, againSeconds: null, apply: async (manager) => { await forget(manager); await remember(manager, { ...done, baseId: await keep(manager, text) }); } };
  const { comparison, addedText, removedText } = excerptOf(cleanBase, cleanSettled);
  const wanted = settledHash !== hashOf(cleanBase) && isWanted(settings, cleanBase, cleanSettled, comparison);
  // Small changes add up until there are enough words, so there the old text stays.
  const isWaiting = settledHash === hashOf(cleanBase) || (!wanted && settings.rule === 'WORDS');
  return {
    verdict, againSeconds: null, apply: async (manager) => {
      await forget(manager);
      if (isWaiting) { await remember(manager, done); return; }
      const afterId = await keep(manager, text);
      if (wanted) await report(manager, watch, { beforeId: memory.baseId, afterId, addedWords: comparison.addedWords, removedWords: comparison.removedWords, addedText, removedText }, settings.tell, settings, now);
      await remember(manager, { ...done, baseId: afterId });
      await tidySnapshots(manager, watchId, afterId);
    },
  };
}

/** Said once when a page cannot be read any more, and once when it can again. */
export async function tellReadable(manager: EntityManager, watch: Watch, verdict: Verdict, isReadable: boolean, now: Date): Promise<void> {
  const { name: siteName } = await manager.findOneByOrFail(Site, { siteId: watch.siteId });
  const page = { siteName, watchName: watch.name, url: watch.url };
  const link = linkOf(`/watches/${watch.watchId}`);
  const channels = (await ChannelService.forWatches(manager, [watch.watchId])).map(({ channel }) => channel);
  await ChannelService.queue(manager, channels, isReadable ? PageMessages.readable(page, link) : PageMessages.unreadable(page, verdict.reason, verdict.detail, link), null, now);
}

const COLLECTED_AT: Record<Exclude<PageTell, 'NOW'>, string> = { DAILY: '0 9 * * *', WEEKLY: '0 9 * * 1' };
/** Everything found before this belongs into a message by now. */
function dueBefore(tell: PageTell, now: Date): Date {
  return tell === 'NOW' ? now : parseExpression(COLLECTED_AT[tell], { currentDate: new Date(now.getTime() + 1), tz: serverEnv().TIME_ZONE }).prev().toDate();
}

/** The collected messages: at nine in the morning, each day or on Mondays, on the clock of TIME_ZONE. */
export async function tellCollected(now = new Date()): Promise<void> {
  await (await systemDataSource()).transaction(async (manager) => {
    // Chosen by the database, so that many that wait for Monday do not stand before those of today.
    const ids: { changeId: string }[] = await manager.query(
      `SELECT c."changeId" FROM "page_change" c JOIN "watch" w USING ("watchId") WHERE c."toldAt" IS NULL
         AND c."foundAt" < CASE coalesce(w."page"->>'tell', w."source"->>'tell', 'NOW') WHEN 'DAILY' THEN $1::timestamptz WHEN 'WEEKLY' THEN $2::timestamptz ELSE $3::timestamptz END
       ORDER BY c."foundAt" LIMIT 1000`, [dueBefore('DAILY', now), dueBefore('WEEKLY', now), now]);
    if (ids.length === 0) return;
    const due = await manager.find(PageChange, { where: { changeId: In(ids.map(({ changeId }) => changeId)) }, relations: { watch: { site: true } }, order: { foundAt: 'ASC' } });
    for (const { channel, watchIds } of await ChannelService.forWatches(manager, [...new Set(due.map(({ watchId }) => watchId))])) {
      const changes = due.filter(({ watchId }) => watchIds.includes(watchId)).map((change) => ({ ...change, siteName: change.watch.site.name, watchName: change.watch.name, url: change.watch.url }));
      await ChannelService.queue(manager, [channel], PageMessages.collected(changes, (changeId) => linkOf(`/changes/${changeId}`), linkOf('/changes')), null, now);
    }
    await manager.update(PageChange, { changeId: In(due.map(({ changeId }) => changeId)) }, { toldAt: now });
  });
}

export async function tidyChanges(): Promise<void> {
  await (await systemDataSource()).query(`DELETE FROM "page_change" WHERE NOT "isKept" AND "foundAt" < now() - make_interval(days => $1)`, [KEEP_CHANGES_DAYS]);
  await (await systemDataSource()).query(`DELETE FROM "watch_value" WHERE "at" < now() - interval '2 years'`);
}
