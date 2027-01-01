import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { logger } from '@/libs/logger';
import { browserOrder, pageOrder, pauseAfter } from '@/modules/page/page.decide';
import { digest, tellReadable, type Outcome } from '@/modules/page/page.keeper';
import PageMessages from '@/modules/page/page.messages';
import { Robots } from '@/modules/page/page.robots';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { Check } from '@/modules/check/entities/Check';
import { BROWSER_TIMEOUT_MS, fetchThroughFetcher, openInBrowser } from '@/modules/fetcher/fetcher.client';
import { FETCH_SECONDS, type FetchAnswer } from '@/modules/fetcher/fetcher.types';
import { endOf, type Ends } from '@/modules/fact/fact.decide';
import { digestFact, tellEnding, type FactLook } from '@/modules/fact/fact.keeper';
import { advanceHost } from '@/modules/host/host.decide';
import { digestHost, type HostLook } from '@/modules/host/host.keeper';
import HistoryService from '@/modules/history/history.service';
import IncidentService from '@/modules/incident/incident.service';
import PlaceService from '@/modules/place/place.service';
import type { SourceKind } from '@/modules/source/source.types';
import { digestSource, lookAt, MAPS_MS } from '@/modules/source/source.keeper';
import { Watch } from './entities/Watch';
import { advance, AGAIN_SECONDS, AT_ONCE, FACT_AGAIN_SECONDS, judge, PAGE_AGAIN_SECONDS, type Verdict } from './watch.decide';
import { NO_NETWORK_DETAIL, WATCHER_AWAY_DETAIL } from './watch.messages';
import { isOwnFault, REFERENCE_MS } from './watch.network';
import { nextRegular } from './watch.schedule';
import WatchService from './watch.service';
import { isPublished, type CheckReason, type WatchKind } from './watch.types';

const MAX_AT_ONCE = 50;
/** Longer than any check can take. After it, a check whose worker was killed is made again. */
const LEASE_MS = (FETCH_SECONDS + 7) * 1000 + REFERENCE_MS;
/** Later than this, there is a gap in the history. Longer than a lease, so that a restart alone is none. */
const LATE_MS = 60_000;

const againOf = (kind: WatchKind): readonly number[] => (isPublished(kind) ? PAGE_AGAIN_SECONDS : kind === 'HTTP' || kind === 'TCP' ? AGAIN_SECONDS : kind === 'HEARTBEAT' ? AT_ONCE : FACT_AGAIN_SECONDS);

/** For a page the robots.txt is read first. */
const leaseOf = ({ watchKind, page }: Watch): number => LEASE_MS + (page?.browser ? BROWSER_TIMEOUT_MS : watchKind === 'HTTP' ? 0 : (FETCH_SECONDS + 3) * 1000 + (watchKind === 'SITEMAP' ? MAPS_MS : 0));

type Taken = { watch: Watch; leaseId: string; plannedAt: Date; startedAt: Date };

/** Makes the checks that are due. There is one, in the one worker. */
export class WatchKeeper {
  /** Host by lease: one connection at a time to each. */
  private readonly hosts = new Map<string, string>();
  private readonly working = new Set<Promise<void>>();
  /** The lease of the watch that has the browser: there is one, and the others are not taken before it is free. */
  private browsing: string | null = null;

  private readonly robots = new Robots((order) => fetchThroughFetcher(order, this.shutdown));

  constructor(private readonly shutdown: AbortSignal) {}

  /** Starts what is due and does not wait for it. */
  async round(now = new Date()): Promise<void> {
    if (this.shutdown.aborted || this.hosts.size >= MAX_AT_ONCE) return;
    for (const taken of await this.take(now)) {
      this.hosts.set(taken.leaseId, taken.watch.host);
      const work = this.perform(taken)
        .catch((error: unknown) => logger.error(`The check of ${taken.watch.name} could not be stored`, error))
        .finally(() => { this.hosts.delete(taken.leaseId); if (this.browsing === taken.leaseId) this.browsing = null; this.working.delete(work); });
      this.working.add(work);
    }
  }

  async settled(): Promise<void> {
    await Promise.all(this.working);
  }

  private async take(now: Date): Promise<Taken[]> {
    return (await systemDataSource()).transaction(async (manager) => {
      const due = `NOT "isPaused" AND "nextCheckAt" <= $1 AND ("leaseUntil" IS NULL OR "leaseUntil" <= $1) AND ($4 OR coalesce("page"->'browser', 'null') = 'null')`;
      const rows: { watchId: string }[] = await manager.query(
        `SELECT "watchId" FROM "watch" WHERE ${due} AND "watchId" IN (
           SELECT DISTINCT ON ("host") "watchId" FROM "watch" WHERE ${due} AND "host" <> ALL($2::varchar[]) ORDER BY "host", "nextCheckAt"
         ) ORDER BY "nextCheckAt" LIMIT $3 FOR UPDATE SKIP LOCKED`, [now, [...this.hosts.values()], MAX_AT_ONCE - this.hosts.size, this.browsing === null]);
      const taken: Taken[] = [];
      for (const { watchId } of rows) {
        const watch = await manager.findOneByOrFail(Watch, { watchId });
        const leaseId = randomUUID();
        if (watch.page?.browser) {
          if (this.browsing !== null) continue;
          this.browsing = leaseId;
        }
        const plannedAt = watch.nextCheckAt ?? now;
        await manager.update(Watch, { watchId }, { leaseId, leaseUntil: new Date(now.getTime() + leaseOf(watch)) });
        taken.push({ watch, leaseId, plannedAt, startedAt: now });
      }
      return taken;
    });
  }

  private async perform({ watch, leaseId, plannedAt, startedAt }: Taken): Promise<void> {
    const { watchId } = watch;
    let answer: FetchAnswer | null = null;
    let verdict: Verdict | null = null;
    let outcome: Outcome | null = null;
    let look: FactLook | HostLook | null = null;
    try {
      if (watch.watchKind === 'PAGE') {
        if (watch.page!.respectRobots && !await this.robots.allows(watch.url)) verdict = { result: 'FAILED', reason: 'ROBOTS', detail: PageMessages.ROBOTS };
        else {
          const { browser } = watch.page!;
          answer = await (browser ? openInBrowser(browserOrder(watch.url, watch.page!, browser), this.shutdown) : fetchThroughFetcher(pageOrder(watch.url, watch.page!, watch.pageMemory), this.shutdown));
          outcome = await digest(watch, answer, startedAt);
          verdict = outcome.verdict;
        }
      } else if (watch.health) {
        look = await digestHost(watch, startedAt, plannedAt, LATE_MS);
        verdict = look.verdict;
      } else if (watch.fact) {
        look = await digestFact(watch, startedAt, plannedAt, LATE_MS, this.shutdown);
        verdict = look.verdict;
      } else if (watch.source) {
        const { source, url } = watch;
        const watchKind = watch.watchKind as SourceKind;
        if (source.respectRobots && watchKind !== 'RELEASE' && !await this.robots.allows(url)) verdict = { result: 'FAILED', reason: 'ROBOTS', detail: PageMessages.ROBOTS };
        else {
          // While something is being confirmed, "nothing new" would be no answer.
          const seen = await lookAt(watchKind, url, source, watch.pageMemory?.pending ? null : watch.pageMemory, (order) => fetchThroughFetcher(order, this.shutdown), source.respectRobots ? (one) => this.robots.allows(one) : undefined);
          answer = seen.answer;
          outcome = await digestSource(watch, seen, startedAt);
          verdict = outcome.verdict;
        }
      } else {
        answer = await fetchThroughFetcher(WatchService.order(watch), this.shutdown);
        verdict = judge(answer, watch.settings);
      }
    } catch (error) {
      if (this.shutdown.aborted) {
        // Due as before, so that the next worker begins with it.
        await (await systemRepository(Watch)).update({ watchId, leaseId }, { leaseId: null, leaseUntil: null });
        return;
      }
      logger.warn(`${watch.name} could not be checked`, error);
    }
    const isOurs = verdict !== null && await isOwnFault(verdict.reason);
    const why = isOurs ? { reason: 'NO_NETWORK' as const, detail: NO_NETWORK_DETAIL } : look?.unknown ?? { reason: 'FETCHER_AWAY' as const, detail: null };
    await this.store({ watch, leaseId, plannedAt, startedAt }, answer, isOurs ? null : verdict, outcome, why, look);
  }

  /** What stands on the same server, or depends on this one, probably fails too. Asked now, even if it was well a second ago, all of it is in one message. */
  private async askNeighbours(manager: EntityManager, { watchId, dependsOnId }: Watch, serverAddress: string | null, now: Date): Promise<void> {
    await manager.query(
      `UPDATE "watch" SET "nextCheckAt" = $1 WHERE NOT "isPaused" AND "watchKind" = 'HTTP' AND "watchId" <> $2 AND "watchState" IN ('UP', 'SLOW') AND "nextCheckAt" > $1 AND "leaseId" IS NULL
       AND ("serverAddress" = $3 OR "dependsOnId" = $2 OR "watchId" = $4)`, [now, watchId, serverAddress, dependsOnId]);
  }

  private async store({ watch, leaseId, plannedAt, startedAt }: Taken, answer: FetchAnswer | null, verdict: Verdict | null, outcome: Outcome | null, whyNot: { reason: CheckReason; detail: string | null }, look: FactLook | HostLook | null): Promise<void> {
    const { watchId } = watch;
    const now = new Date();
    const isPage = isPublished(watch.watchKind);
    const regular = look?.nextAt ?? nextRegular(watch, watchId, watch.plannedAt, now);
    // The computer slept or stood still in the middle of this check, so the ones that were due after it are missing too.
    const due = look?.nextAt ? now : nextRegular(watch, watchId, watch.plannedAt, startedAt);
    const missedAt = now.getTime() - due.getTime() > LATE_MS ? due : null;
    const standing = { state: watch.watchState, streak: watch.streak };
    const [isSure, begin] = look && 'isSure' in look ? [look.isSure, look.since ?? startedAt] : [null, startedAt];
    const advanced = verdict && (isSure === null ? advance(standing, verdict.result, againOf(watch.watchKind)) : advanceHost(standing, verdict.result, isSure));
    const next = advanced && verdict.result === 'FAILED' ? await PlaceService.confirm(watch, advanced, startedAt, now) : advanced;
    // To confirm a change, to look at a failure again, or not before the other side wants to be asked.
    const soon = Math.min(next?.againSeconds ?? Infinity, outcome?.againSeconds ?? look?.againSeconds ?? Infinity);
    const planned = soon === Infinity ? regular : new Date(now.getTime() + soon * 1000);
    const pause = isPage && answer && pauseAfter(answer, now);
    const earliest = new Date(now.getTime() + (pause || 0) * 1000);
    const [ms, address] = [answer ? answer.steps.total : look?.ms ?? null, answer?.address ?? look?.address ?? null];
    const ends: Ends | null = look?.ends ?? (watch.watchKind === 'HTTP' ? endOf(answer?.certificate ?? null) : null);
    const isChanged = next !== null && next.state !== watch.watchState;
    await (await systemDataSource()).transaction(async (manager) => {
      const { affected } = await manager.update(Watch, { watchId, leaseId }, {
        leaseId: null, leaseUntil: null, plannedAt: regular, isMeasured: verdict !== null, lastCheckAt: startedAt,
        nextCheckAt: pause && planned < earliest ? earliest : planned,
        ...(next && verdict ? {
          watchState: next.state, streak: next.streak, lastMs: ms, lastReason: verdict.reason, lastDetail: verdict.detail,
          // It went down when it failed first, not when that was certain.
          ...(isChanged && (next.state !== 'DOWN' || watch.watchState !== 'SUSPECT') ? { stateSince: begin } : {}),
        } : { lastReason: whyNot.reason, lastDetail: whyNot.detail }),
        ...(address ? { serverAddress: address } : {}),
      });
      // Changed, paused or deleted meanwhile, or taken over after the lease had ended.
      if (affected !== 1) return;
      await outcome?.apply(manager);
      await look?.apply?.(manager);
      if (ends && verdict) await tellEnding(manager, watch, ends, now);
      if (isPage && isChanged && verdict && (next.state === 'DOWN' || watch.watchState === 'DOWN')) await tellReadable(manager, watch, verdict, next.state !== 'DOWN', now);
      else if (isChanged && verdict && !isPage) {
        if (next.state === 'DOWN') await IncidentService.wentDown(manager, watch, { since: watch.watchState === 'SUSPECT' ? watch.stateSince : begin, reason: verdict.reason, detail: verdict.detail }, now);
        if (watch.watchState === 'DOWN') await IncidentService.cameBack(manager, watchId, now);
        if (next.state === 'SLOW' && (watch.watchKind !== 'HOST' || watch.watchState !== 'DOWN')) await IncidentService.gotSlow(manager, watch, verdict.detail, now);
        if (next.state === 'ONE_PLACE') await PlaceService.tellOnlyHere(manager, watch, verdict.detail, now);
        if (next.state === 'SUSPECT') await this.askNeighbours(manager, watch, address ?? watch.serverAddress, now);
      }
      if (isSure !== null && !isChanged && watch.watchState === 'DOWN' && verdict?.result === 'FAILED' && verdict.detail !== watch.lastDetail) await IncidentService.nowIs(manager, watchId, verdict);
      if (startedAt.getTime() - plannedAt.getTime() > LATE_MS) await HistoryService.noteGap(manager, watchId, plannedAt);
      if (!next || !verdict) await HistoryService.note(manager, watchId, 'UNKNOWN', startedAt);
      else if (next.state === 'DOWN') await HistoryService.note(manager, watchId, 'DOWN', watch.watchState === 'SUSPECT' ? watch.stateSince : begin, isChanged ? await HistoryService.plannedUntil(manager, watch, now) : null);
      // While a failure is being looked at, it stays what it was.
      else if (next.state !== 'SUSPECT') await HistoryService.note(manager, watchId, 'UP', startedAt);
      if (missedAt) {
        await HistoryService.noteGap(manager, watchId, missedAt);
        await manager.insert(Check, { watchId, startedAt: now, plannedAt: missedAt, checkId: randomUUID(), checkResult: 'NOT_MEASURED', reason: 'WATCHER_AWAY', detail: WATCHER_AWAY_DETAIL });
      }
      const base = { watchId, startedAt, plannedAt };
      if (startedAt.getTime() - plannedAt.getTime() > LATE_MS && whyNot.reason !== 'WATCHER_AWAY') {
        await manager.insert(Check, { ...base, startedAt: new Date(startedAt.getTime() - 1), checkId: randomUUID(), checkResult: 'NOT_MEASURED', reason: 'WATCHER_AWAY', detail: WATCHER_AWAY_DETAIL });
      }
      const isFirstFailure = verdict?.result === 'FAILED' && !['SUSPECT', 'ONE_PLACE', 'DOWN'].includes(watch.watchState);
      await manager.insert(Check, {
        ...base, checkId: randomUUID(), checkResult: verdict?.result ?? 'NOT_MEASURED', reason: verdict ? verdict.reason : whyNot.reason, detail: verdict ? verdict.detail : whyNot.detail,
        nameMs: answer?.steps.name ?? null, connectMs: answer?.steps.connect ?? null, tlsMs: answer?.steps.tls ?? null, firstByteMs: answer?.steps.firstByte ?? null, totalMs: ms,
        statusCode: answer?.status ?? null,
        evidence: isFirstFailure && answer ? { url: answer.url, step: answer.failure?.step ?? null, headers: answer.headers, text: answer.text } : null,
      });
    });
  }
}
