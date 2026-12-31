import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { unhidden, withoutQuery } from '@/libs/hide';
import { logger } from '@/libs/logger';
import { storable } from '@/libs/storable';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import type { AuditAction } from '@/modules/audit_log/audit_log.types';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import HistoryService from '@/modules/history/history.service';
import IncidentService from '@/modules/incident/incident.service';
import PictureService from '@/modules/picture/picture.service';
import { Site } from '@/modules/site/entities/Site';
import { StatusItem } from '@/modules/status_page/entities/StatusItem';
import { Watch } from './entities/Watch';
import { judge, wantedTexts, type Verdict } from './watch.decide';
import type { WatchSettingsInput } from './watch.dto';
import { closeHeaders, completeHeaders, openHeaders } from './watch.headers';
import WatchMessages from './watch.messages';
import type { Rhythm } from './watch.rhythm';
import { firstRegular } from './watch.schedule';
import { SAMPLE_CHARS, SafeWatchSchema, type CheckResult, type HttpSettings, type PictureView, type SafeWatch, type Sample } from './watch.types';

/** How many of the last checks the list shows. */
const RECENT = 30;

export type WatchWithSite = SafeWatch & { site: { siteId: string; name: string; tags: string[] } };

export type TrialResult = { verdict: Verdict; answer: FetchAnswer };

const settingsOf = ({ method, followRedirects, expectedStatus, mustContain, mustNotContain, slowMs }: WatchSettingsInput): HttpSettings => ({ method, followRedirects, expectedStatus, mustContain, mustNotContain, slowMs });
export const rhythmOf = ({ rhythm, intervalSeconds, schedule, timeZone }: Pick<WatchSettingsInput, 'rhythm' | 'intervalSeconds' | 'schedule' | 'timeZone'>): Rhythm =>
  rhythm === 'INTERVAL' ? { intervalSeconds, schedule: null, timeZone: null } : { intervalSeconds: null, schedule, timeZone };
const withSite = (watch: Watch): WatchWithSite => ({ ...SafeWatchSchema.parse(watch), site: { siteId: watch.site.siteId, name: watch.site.name, tags: watch.site.tags } });

export function orderOf(url: string, settings: HttpSettings, headers: Record<string, string>): FetchOrder {
  return { url, method: settings.method, followRedirects: settings.followRedirects, headers, find: wantedTexts(settings) };
}

export default class WatchService {
  static async list(): Promise<(WatchWithSite & { recent: { result: CheckResult; ms: number | null }[]; picture: PictureView | null })[]> {
    const repository = await systemRepository(Watch);
    const watches = await repository.find({ relations: { site: true }, order: { site: { name: 'ASC' }, name: 'ASC' } });
    const rows: { watchId: string; result: CheckResult; ms: number | null }[] = await repository.query(
      `SELECT w."watchId", c."checkResult" AS result, c."totalMs" AS ms FROM "watch" w
       CROSS JOIN LATERAL (SELECT "checkResult", "totalMs", "startedAt" FROM "check" WHERE "watchId" = w."watchId" ORDER BY "startedAt" DESC LIMIT $1) c ORDER BY c."startedAt"`, [RECENT]);
    const recent = new Map<string, { result: CheckResult; ms: number | null }[]>();
    for (const { watchId, result, ms } of rows) recent.set(watchId, [...(recent.get(watchId) ?? []), { result, ms }]);
    const pictures = await PictureService.of(watches);
    return watches.map((watch) => ({ ...withSite(watch), recent: recent.get(watch.watchId) ?? [], picture: pictures.get(watch.watchId) ?? null }));
  }

  static async get(watchId: string): Promise<WatchWithSite & { sample: Sample | null; picture: PictureView | null }> {
    const watch = await this.find(watchId);
    return { ...withSite(watch), sample: watch.sample, picture: (await PictureService.of([watch])).get(watchId) ?? null };
  }

  /** Inside the transaction of the caller. The first check is made at once. */
  static async insert(manager: EntityManager, siteId: string, input: WatchSettingsInput, now = new Date()): Promise<string> {
    const watchId = randomUUID();
    const rhythm = rhythmOf(input);
    await manager.insert(Watch, {
      watchId, siteId, name: input.name, watchKind: 'HTTP', url: input.url, host: new URL(input.url).hostname, settings: settingsOf(input), ...rhythm,
      ...closeHeaders(watchId, completeHeaders(input, null)), sample: storable(input.sample ?? null), dependsOnId: input.dependsOnId, channelIds: input.channelIds, nextCheckAt: now, plannedAt: firstRegular(rhythm, watchId, now), stateSince: now,
    });
    return watchId;
  }

  static async add(siteId: string, input: WatchSettingsInput, userId: string): Promise<string> {
    return (await systemDataSource()).transaction(async (manager) => {
      const watchId = await this.insert(manager, siteId, input);
      await this.record(manager, userId, 'WATCH_ADDED', input.name, input.url);
      return watchId;
    });
  }

  static async change(watchId: string, given: WatchSettingsInput, userId: string, isKey = false, now = new Date()): Promise<void> {
    await this.edit(watchId, async (watch, manager) => {
      if (watch.watchKind !== 'HTTP') throw new AppError(WatchMessages.WRONG_KIND, 409);
      const input = { ...given, url: unhidden(given.url, watch.url) };
      const rhythm = rhythmOf(input);
      const isElsewhere = watch.url !== input.url;
      // Strangers follow the links of a status page, so only a person says where they lead.
      if (isElsewhere && isKey && await manager.existsBy(StatusItem, { watchId, page: { showsAddresses: true } })) throw new AppError(WatchMessages.IS_LINKED, 403);
      await this.refuseRing(manager, watchId, input.dependsOnId);
      if (isElsewhere) { await IncidentService.letGo(manager, watchId, now); await HistoryService.cut(manager, watchId, now); }
      await manager.update(Watch, { watchId }, {
        name: input.name, url: input.url, host: new URL(input.url).hostname, settings: settingsOf(input), ...rhythm, dependsOnId: input.dependsOnId, channelIds: input.channelIds, ...closeHeaders(watchId, completeHeaders(input, watch)),
        ...(input.sample !== undefined || isElsewhere ? { sample: storable(input.sample ?? null) } : {}),
        ...(watch.isPaused ? {} : { nextCheckAt: now }), plannedAt: firstRegular(rhythm, watchId, now),
        // What is running now was asked with the old settings.
        leaseId: null, leaseUntil: null,
        ...(isElsewhere ? { watchState: 'NEW' as const, stateSince: now, streak: 0, isMeasured: true, lastReason: null, lastDetail: null, lastMs: null } : {}),
      });
      await this.record(manager, userId, 'WATCH_CHANGED', input.name, input.url);
    });
  }

  static async setPaused(watchId: string, isPaused: boolean, userId: string, now = new Date()): Promise<void> {
    await this.edit(watchId, async (watch, manager) => {
      if (watch.isPaused === isPaused) return;
      if (isPaused) { await IncidentService.letGo(manager, watchId, now); await HistoryService.cut(manager, watchId, now); }
      // Nothing is known about the time of the pause, so a state from before it does not count any more.
      await manager.update(Watch, { watchId }, {
        isPaused, leaseId: null, leaseUntil: null, nextCheckAt: isPaused ? null : now, plannedAt: firstRegular(watch, watchId, now),
        ...(isPaused ? {} : { watchState: 'NEW' as const, stateSince: now, streak: 0, isMeasured: true, lastReason: null, lastDetail: null }),
      });
      // A job gets its whole time again.
      if (!isPaused && watch.factMemory) await manager.update(Watch, { watchId }, { factMemory: { ...watch.factMemory, since: now.toISOString() } });
      await this.record(manager, userId, isPaused ? 'WATCH_PAUSED' : 'WATCH_RESUMED', watch.name, watch.url);
    });
  }

  static async remove(watchId: string, userId: string): Promise<void> {
    await this.edit(watchId, async (watch, manager) => {
      await IncidentService.letGo(manager, watchId, new Date());
      await manager.delete(Watch, { watchId });
      await this.record(manager, userId, 'WATCH_REMOVED', watch.name, watch.url);
    });
  }

  /** The worker does it within a second. The regular times stay as they are. */
  static async checkNow(watchId: string, now = new Date()): Promise<void> {
    await this.edit(watchId, async (watch, manager) => {
      if (watch.isPaused) throw new AppError(WatchMessages.IS_PAUSED, 409);
      const isRunning = watch.leaseUntil !== null && watch.leaseUntil > now;
      if (!isRunning) await manager.update(Watch, { watchId }, { nextCheckAt: now });
    });
  }

  /** Shows what a check would find, and stores nothing. */
  static async try(input: WatchSettingsInput, watchId: string | null): Promise<TrialResult> {
    const headers = completeHeaders(input, watchId ? await this.find(watchId) : null);
    const settings = settingsOf(input);
    const answer = await fetchThroughFetcher({ ...orderOf(input.url, settings, headers), keepBytes: SAMPLE_CHARS }).catch((error: unknown) => {
      logger.error('A trial could not be made', error);
      throw new AppError(WatchMessages.FETCHER_AWAY, 503);
    });
    return { verdict: judge(answer, settings), answer };
  }

  /** With the headers in the clear: only for who makes the check. */
  static order(watch: Watch): FetchOrder {
    return orderOf(watch.url, watch.settings, openHeaders(watch));
  }

  private static async find(watchId: string): Promise<Watch> {
    const watch = await (await systemRepository(Watch)).findOne({ where: { watchId }, relations: { site: true } });
    if (!watch) throw new AppError(WatchMessages.NOT_FOUND, 404);
    return watch;
  }

  /** Locked, so that a check that ends in the same moment cannot write over the change. */
  static async edit(watchId: string, work: (watch: Watch, manager: EntityManager) => Promise<void>): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const watch = await manager.findOne(Watch, { where: { watchId }, lock: { mode: 'pessimistic_write' } });
      if (!watch) throw new AppError(WatchMessages.NOT_FOUND, 404);
      await work(watch, manager);
    });
  }

  /** The site with this name; a new one if there is none. */
  static async siteFor(manager: EntityManager, name: string, tags: string[] = []): Promise<string> {
    await manager.createQueryBuilder().insert().into(Site).values({ name, tags }).orIgnore().execute();
    return (await manager.findOneByOrFail(Site, { name })).siteId;
  }

  /** The same for many at once, with one question to the database. */
  static async refuseRings(manager: EntityManager): Promise<void> {
    const parents = new Map((await manager.find(Watch, { select: { watchId: true, dependsOnId: true } })).map(({ watchId, dependsOnId }) => [watchId, dependsOnId]));
    const good = new Set<string>();
    for (const first of parents.keys()) {
      const way = new Set<string>();
      for (let next: string | null | undefined = first; next && !good.has(next); next = parents.get(next)) {
        if (way.has(next)) throw new AppError(WatchMessages.RING, 400);
        way.add(next);
      }
      for (const one of way) good.add(one);
    }
  }

  static async refuseRing(manager: EntityManager, watchId: string, dependsOnId: string | null): Promise<void> {
    const seen = new Set<string>();
    for (let next = dependsOnId; next && !seen.has(next);) {
      if (next === watchId) throw new AppError(WatchMessages.RING, 400);
      seen.add(next);
      next = (await manager.findOneBy(Watch, { watchId: next }))?.dependsOnId ?? null;
    }
  }

  static record(manager: EntityManager, userId: string, action: AuditAction, target: string, detail: string): Promise<void> {
    return AuditLogService.record({ userId, action, target, detail: withoutQuery(detail).slice(0, 500) }, manager);
  }
}
