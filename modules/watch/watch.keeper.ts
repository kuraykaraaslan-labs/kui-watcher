import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { Check } from '@/modules/check/entities/Check';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { FETCH_SECONDS, type FetchAnswer } from '@/modules/fetcher/fetcher.types';
import IncidentService from '@/modules/incident/incident.service';
import { Watch } from './entities/Watch';
import { advance, judge, type Verdict } from './watch.decide';
import { NO_NETWORK_DETAIL, WATCHER_AWAY_DETAIL } from './watch.messages';
import { isOwnFault, REFERENCE_MS } from './watch.network';
import { nextRegular } from './watch.schedule';
import WatchService from './watch.service';
import type { CheckReason } from './watch.types';

const MAX_AT_ONCE = 50;
/** Longer than any check can take. After it, a check whose worker was killed is made again. */
const LEASE_MS = (FETCH_SECONDS + 7) * 1000 + REFERENCE_MS;
/** Later than this, there is a gap in the history. Longer than a lease, so that a restart alone is none. */
const LATE_MS = 60_000;

type Taken = { watch: Watch; leaseId: string; plannedAt: Date; startedAt: Date };

/** Makes the checks that are due. There is one, in the one worker. */
export class WatchKeeper {
  /** Host by lease: one connection at a time to each. */
  private readonly hosts = new Map<string, string>();
  private readonly working = new Set<Promise<void>>();

  constructor(private readonly shutdown: AbortSignal) {}

  /** Starts what is due and does not wait for it. */
  async round(now = new Date()): Promise<void> {
    if (this.shutdown.aborted || this.hosts.size >= MAX_AT_ONCE) return;
    for (const taken of await this.take(now)) {
      this.hosts.set(taken.leaseId, taken.watch.host);
      const work = this.perform(taken)
        .catch((error: unknown) => logger.error(`The check of ${taken.watch.name} could not be stored`, error))
        .finally(() => { this.hosts.delete(taken.leaseId); this.working.delete(work); });
      this.working.add(work);
    }
  }

  async settled(): Promise<void> {
    await Promise.all(this.working);
  }

  private async take(now: Date): Promise<Taken[]> {
    return (await systemDataSource()).transaction(async (manager) => {
      const due = `NOT "isPaused" AND "nextCheckAt" <= $1 AND ("leaseUntil" IS NULL OR "leaseUntil" <= $1)`;
      const rows: { watchId: string }[] = await manager.query(
        `SELECT "watchId" FROM "watch" WHERE ${due} AND "watchId" IN (
           SELECT DISTINCT ON ("host") "watchId" FROM "watch" WHERE ${due} AND "host" <> ALL($2::varchar[]) ORDER BY "host", "nextCheckAt"
         ) ORDER BY "nextCheckAt" LIMIT $3 FOR UPDATE SKIP LOCKED`, [now, [...this.hosts.values()], MAX_AT_ONCE - this.hosts.size]);
      const taken: Taken[] = [];
      for (const { watchId } of rows) {
        const watch = await manager.findOneByOrFail(Watch, { watchId });
        const leaseId = randomUUID();
        const plannedAt = watch.nextCheckAt ?? now;
        await manager.update(Watch, { watchId }, { leaseId, leaseUntil: new Date(now.getTime() + LEASE_MS) });
        taken.push({ watch, leaseId, plannedAt, startedAt: now });
      }
      return taken;
    });
  }

  private async perform({ watch, leaseId, plannedAt, startedAt }: Taken): Promise<void> {
    const { watchId } = watch;
    let answer: FetchAnswer | null = null;
    try {
      answer = await fetchThroughFetcher(WatchService.order(watch), this.shutdown);
    } catch (error) {
      if (this.shutdown.aborted) {
        // Due as before, so that the next worker begins with it.
        await (await systemRepository(Watch)).update({ watchId, leaseId }, { leaseId: null, leaseUntil: null });
        return;
      }
      logger.warn(`${watch.name} could not be checked`, error);
    }
    const verdict = answer && judge(answer, watch.settings);
    const isOurs = verdict !== null && await isOwnFault(verdict.reason);
    await this.store({ watch, leaseId, plannedAt, startedAt }, answer, isOurs ? null : verdict, isOurs ? 'NO_NETWORK' : 'FETCHER_AWAY');
  }

  /** What stands on the same server, or depends on this one, probably fails too. Asked now, even if it was well a second ago, all of it is in one message. */
  private async askNeighbours(manager: EntityManager, { watchId, dependsOnId }: Watch, serverAddress: string | null, now: Date): Promise<void> {
    await manager.query(
      `UPDATE "watch" SET "nextCheckAt" = $1 WHERE NOT "isPaused" AND "watchId" <> $2 AND "watchState" IN ('UP', 'SLOW') AND "nextCheckAt" > $1 AND "leaseId" IS NULL
       AND ("serverAddress" = $3 OR "dependsOnId" = $2 OR "watchId" = $4)`, [now, watchId, serverAddress, dependsOnId]);
  }

  private async store({ watch, leaseId, plannedAt, startedAt }: Taken, answer: FetchAnswer | null, verdict: Verdict | null, whyNot: CheckReason): Promise<void> {
    const { watchId } = watch;
    const now = new Date();
    const regular = nextRegular(watch, watchId, watch.plannedAt, now);
    const next = verdict && advance({ state: watch.watchState, streak: watch.streak }, verdict.result);
    const isChanged = next !== null && next.state !== watch.watchState;
    await (await systemDataSource()).transaction(async (manager) => {
      const { affected } = await manager.update(Watch, { watchId, leaseId }, {
        leaseId: null, leaseUntil: null, plannedAt: regular, isMeasured: verdict !== null, lastCheckAt: startedAt,
        nextCheckAt: next?.againSeconds ? new Date(now.getTime() + next.againSeconds * 1000) : regular,
        ...(next && verdict ? {
          watchState: next.state, streak: next.streak, lastMs: answer?.steps.total ?? null, lastReason: verdict.reason, lastDetail: verdict.detail,
          // It went down when it failed first, not when that was certain.
          ...(isChanged && next.state !== 'DOWN' ? { stateSince: startedAt } : {}),
        } : { lastReason: whyNot, lastDetail: whyNot === 'NO_NETWORK' ? NO_NETWORK_DETAIL : null }),
        ...(answer?.address ? { serverAddress: answer.address } : {}),
      });
      // Changed, paused or deleted meanwhile, or taken over after the lease had ended.
      if (affected !== 1) return;
      if (isChanged && verdict) {
        if (next.state === 'DOWN') await IncidentService.wentDown(manager, watch, { since: watch.stateSince, reason: verdict.reason, detail: verdict.detail }, now);
        if (watch.watchState === 'DOWN') await IncidentService.cameBack(manager, watchId, now);
        if (next.state === 'SLOW') await IncidentService.gotSlow(manager, watch, verdict.detail, now);
        if (next.state === 'SUSPECT') await this.askNeighbours(manager, watch, answer?.address ?? watch.serverAddress, now);
      }
      const base = { watchId, startedAt, plannedAt };
      if (startedAt.getTime() - plannedAt.getTime() > LATE_MS) {
        await manager.insert(Check, { ...base, startedAt: new Date(startedAt.getTime() - 1), checkId: randomUUID(), checkResult: 'NOT_MEASURED', reason: 'WATCHER_AWAY', detail: WATCHER_AWAY_DETAIL });
      }
      const isFirstFailure = verdict?.result === 'FAILED' && !['SUSPECT', 'DOWN'].includes(watch.watchState);
      await manager.insert(Check, {
        ...base, checkId: randomUUID(), checkResult: verdict?.result ?? 'NOT_MEASURED', reason: verdict ? verdict.reason : whyNot, detail: verdict ? verdict.detail : whyNot === 'NO_NETWORK' ? NO_NETWORK_DETAIL : null,
        nameMs: answer?.steps.name ?? null, connectMs: answer?.steps.connect ?? null, tlsMs: answer?.steps.tls ?? null, firstByteMs: answer?.steps.firstByte ?? null, totalMs: answer?.steps.total ?? null,
        statusCode: answer?.status ?? null,
        // PostgreSQL takes no NUL in a text.
        evidence: isFirstFailure && answer ? JSON.parse(JSON.stringify({ url: answer.url, step: answer.failure?.step ?? null, headers: answer.headers, text: answer.text }).replaceAll('\\u0000', '')) : null,
      });
    });
  }
}
