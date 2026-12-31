import 'server-only';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { NextRequest } from 'next/server';
import { In, IsNull, LessThan, MoreThan, MoreThanOrEqual, Not, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import type { AuditAction } from '@/modules/audit_log/audit_log.types';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import HealthService from '@/modules/common/health.service';
import { judgeRecords, judgeTcp } from '@/modules/fact/fact.decide';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import { judge, type Standing, type Verdict } from '@/modules/watch/watch.decide';
import WatchService from '@/modules/watch/watch.service';
import type { WatchKind } from '@/modules/watch/watch.types';
import { Place } from './entities/Place';
import { PlaceCheck } from './entities/PlaceCheck';
import { opinionOf } from './place.decide';
import PlaceMessages, { awayMessage, backMessage, onlyHereMessage } from './place.messages';
import { AWAY_SECONDS, HOLD_SECONDS, MOST_TASKS, type AskDTO, type PlaceRow, type PlaceView, type ResultDTO, type Task } from './place.types';
import type { z } from 'zod';

/** What can be asked from anywhere with the same answer. A registration comes from its registry, and a job calls by itself. */
const ASKABLE: WatchKind[] = ['HTTP', 'TCP', 'CERTIFICATE', 'DNS'];
const LOOK_EVERY_MS = 500;
/** The order is no longer worth anything after this. */
const STALE_MS = 60_000;
const SILENT_MS = 600_000;
const AGAIN_SECONDS = 5;
const DAY_MS = 86_400_000;
const KEEP_MS = 14 * DAY_MS;
const shared = globalThis as typeof globalThis & { placesWaiting?: Map<string, symbol> };
const waiting = (shared.placesWaiting ??= new Map());
const placesLink = (): string => `${serverEnv().PANEL_URL.replace(/\/$/, '')}/settings/places`;
const presentSince = (now: Date): Date => new Date(now.getTime() - AWAY_SECONDS * 1000);

function taskOf(watch: Watch, taskId: string): Task {
  const fact = watch.fact;
  if (!fact) return { taskId, work: { kind: 'FETCH', order: WatchService.order(watch) } };
  const { host, port } = fact;
  const order = watch.watchKind === 'TCP' ? { kind: 'TCP' as const, host, port, isGreeted: fact.greeting !== '' } : watch.watchKind === 'DNS' ? { kind: 'DNS' as const, host, type: fact.recordType } : { kind: 'TLS' as const, host, port };
  return { taskId, work: { kind: 'PROBE', order } };
}
/** By the same rules as here: the place only says what it saw. */
function verdictOf(watch: Watch, seen: z.output<typeof ResultDTO>['seen']): Verdict {
  if (seen.kind === 'FETCH') return judge(seen.answer, watch.settings);
  const { answer } = seen;
  if (answer.failure) return { result: 'FAILED', ...answer.failure };
  if (watch.watchKind === 'TCP') return judgeTcp(answer, watch.fact!);
  // Without an expected value every answer is a good one.
  return watch.watchKind === 'DNS' ? judgeRecords(answer.records ?? [], watch.fact!) : { result: 'OK', reason: null, detail: null };
}

export default class PlaceService {
  static async list(now = new Date()): Promise<PlaceRow[]> {
    const rows = await (await systemRepository(Place)).find({ order: { createdAt: 'ASC' } });
    return rows.map(({ placeId, name, seenAt, canTell, version }) => ({ placeId, name, seenAt: seenAt?.toISOString() ?? null, isAway: !seenAt || seenAt < presentSince(now), canTell, version }));
  }

  /** The token is given back once and never again. */
  static async add(name: string, userId: string): Promise<{ placeId: string; token: string }> {
    const [placeId, token] = [randomUUID(), randomToken()];
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(Place, { placeId, name, tokenHash: hashToken(token) });
      await AuditLogService.record({ userId, action: 'PLACE_ADDED', target: name }, manager);
    }).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(PlaceMessages.EXISTS, 409) : error; });
    return { placeId, token };
  }

  static async renew(placeId: string, userId: string): Promise<{ token: string }> {
    const token = randomToken();
    await this.edit(placeId, userId, 'PLACE_TOKEN_CHANGED', (manager) => manager.update(Place, { placeId }, { tokenHash: hashToken(token) }));
    return { token };
  }

  static async remove(placeId: string, userId: string): Promise<void> {
    await this.edit(placeId, userId, 'PLACE_REMOVED', (manager) => manager.delete(Place, { placeId }));
  }

  private static async edit(placeId: string, userId: string, action: AuditAction, work: (manager: EntityManager) => Promise<unknown>): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const place = await manager.findOneBy(Place, { placeId });
      if (!place) throw new AppError(PlaceMessages.NOT_FOUND, 404);
      await work(manager);
      await AuditLogService.record({ userId, action, target: place.name }, manager);
    });
  }

  /** Who calls? Only by its token; a session of the panel does not count here. */
  static async byRequest(request: NextRequest): Promise<Place> {
    const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
    const place = token && await (await systemRepository(Place)).findOneBy({ tokenHash: hashToken(token) });
    if (!place) throw new AppError(PlaceMessages.WRONG_TOKEN, 401);
    return place;
  }

  /** Waits a while for something to do, so that a place far away begins within half a second. */
  static async work({ placeId, tokenHash }: Place, { version, canTell, canWait }: z.output<typeof AskDTO>, gone: AbortSignal): Promise<{ tasks: Task[]; isWell: boolean }> {
    await (await systemRepository(Place)).update({ placeId }, { seenAt: new Date(), version, canTell });
    const { status } = await HealthService.check();
    const until = Date.now() + (canWait ? HOLD_SECONDS * 1000 : 0);
    let tasks: Task[] = [];
    // One question waits for each place. A later one takes its turn, for example after a restart there.
    const turn = Symbol(placeId);
    waiting.set(placeId, turn);
    while (!gone.aborted && waiting.get(placeId) === turn && status === 'ok' && (tasks = await this.take(placeId, tokenHash, new Date())).length === 0 && Date.now() < until) await sleep(LOOK_EVERY_MS);
    if (waiting.get(placeId) === turn) waiting.delete(placeId);
    return { tasks, isWell: status === 'ok' };
  }

  private static async take(placeId: string, tokenHash: string, now: Date): Promise<Task[]> {
    const checks = await systemRepository(PlaceCheck);
    const [rows] = await checks.query(
      `UPDATE "place_check" SET "takenAt" = $2 WHERE "placeCheckId" IN (
         SELECT "placeCheckId" FROM "place_check" WHERE "placeId" = $1 AND "takenAt" IS NULL AND "askedAt" > $3 AND EXISTS (SELECT 1 FROM "place" p WHERE p."placeId" = $1 AND p."tokenHash" = $5) ORDER BY "askedAt" LIMIT $4 FOR UPDATE SKIP LOCKED
       ) RETURNING "placeCheckId", "watchId"`, [placeId, now, new Date(now.getTime() - STALE_MS), MOST_TASKS, tokenHash]) as [{ placeCheckId: string; watchId: string }[], number];
    if (rows.length === 0) return [];
    const watches = await (await systemRepository(Watch)).findBy({ watchId: In(rows.map(({ watchId }) => watchId)) });
    return rows.flatMap(({ placeCheckId, watchId }) => { const watch = watches.find((one) => one.watchId === watchId); return watch ? [taskOf(watch, placeCheckId)] : []; });
  }

  static async answer({ placeId }: Place, { taskId, isAlone, seen }: z.output<typeof ResultDTO>, now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const check = await manager.findOne(PlaceCheck, { where: { placeCheckId: taskId, placeId, answeredAt: IsNull() } });
      const watch = check && await manager.findOneBy(Watch, { watchId: check.watchId });
      // Deleted meanwhile, or answered twice.
      if (!check || !watch || (seen.kind === 'FETCH') !== (watch.watchKind === 'HTTP')) return;
      const verdict = verdictOf(watch, seen);
      const isOwn = verdict.result === 'FAILED' && isAlone;
      await manager.update(PlaceCheck, { placeCheckId: taskId }, {
        answeredAt: now, checkResult: isOwn ? 'NOT_MEASURED' : verdict.result, reason: isOwn ? 'NO_NETWORK' : verdict.reason, detail: isOwn ? null : verdict.detail?.slice(0, 1_000) ?? null,
        totalMs: seen.kind === 'FETCH' ? seen.answer.steps.total : seen.answer.ms,
      });
      // It sees a failure that we have not seen yet: look at once.
      if (verdict.result === 'FAILED' && !isOwn) await manager.update(Watch, { watchId: watch.watchId, isPaused: false, leaseId: IsNull(), watchState: In(['UP', 'SLOW', 'ONE_PLACE']), nextCheckAt: MoreThan(now) }, { nextCheckAt: now });
    });
  }

  private static async present(manager: EntityManager, now: Date): Promise<Place[]> {
    return manager.findBy(Place, { seenAt: MoreThan(presentSince(now)) });
  }

  /** Before a failure counts as "down": what do the others see? Also asks them, from the first failure on, so that the answer is there in time. */
  static async confirm(watch: Watch, next: Standing & { againSeconds: number | null }, startedAt: Date, now: Date): Promise<Standing & { againSeconds: number | null }> {
    const { watchId, watchKind, watchState, streak } = watch;
    if (watchState === 'DOWN' || !ASKABLE.includes(watchKind)) return next;
    const manager = (await systemDataSource()).manager;
    const placeIds = (await this.present(manager, now)).map(({ placeId }) => placeId);
    const since = watchState === 'SUSPECT' || watchState === 'ONE_PLACE' ? watch.stateSince : startedAt;
    const looks = placeIds.length === 0 ? [] : await manager.find(PlaceCheck, { where: { watchId, placeId: In(placeIds), askedAt: MoreThanOrEqual(since) }, order: { askedAt: 'DESC' }, take: 20 });
    const { opinion, isAsked } = opinionOf(looks, placeIds.length > 0, startedAt, now);
    if (isAsked) await manager.insert(PlaceCheck, placeIds.map((placeId) => ({ placeId, watchId, askedAt: now })));
    if (next.state !== 'DOWN' || opinion === 'SAME' || opinion === 'NOBODY') return next;
    if (opinion === 'ONLY_HERE') return { state: 'ONE_PLACE', streak: 0, againSeconds: null };
    return { state: watchState === 'ONE_PLACE' ? 'ONE_PLACE' : 'SUSPECT', streak, againSeconds: AGAIN_SECONDS };
  }

  static async tellOnlyHere(manager: EntityManager, watch: Watch, detail: string | null, now: Date): Promise<void> {
    const { watchId, name: watchName, url } = watch;
    const site = await manager.findOneByOrFail(Site, { siteId: watch.siteId });
    if (await MaintenanceService.until(manager, site.tags, now)) return;
    const channels = (await ChannelService.forWatches(manager, [watchId])).map(({ channel }) => channel);
    await ChannelService.queue(manager, channels, onlyHereMessage({ siteName: site.name, watchName, url: url.split('?')[0]!, detail }, `${serverEnv().PANEL_URL.replace(/\/$/, '')}/watches/${watchId}`), null, now);
  }

  /** The regular looks for the response times, and whether a place fell silent. `isSettled`: the watcher itself has been there for a while. */
  static async round(now: Date, isSettled: boolean): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.query(
        `INSERT INTO "place_check" ("placeId", "watchId", "askedAt")
         SELECT p."placeId", w."watchId", $1::timestamptz FROM "place" p CROSS JOIN "watch" w
         WHERE p."seenAt" > $2 AND NOT w."isPaused" AND w."watchKind" IN ('HTTP', 'TCP') AND w."watchState" <> 'NEW'
           AND NOT EXISTS (SELECT 1 FROM "place_check" c WHERE c."watchId" = w."watchId" AND c."placeId" = p."placeId"
             AND c."askedAt" > $1::timestamptz - make_interval(secs => greatest(300, coalesce(w."intervalSeconds", 3600))))
         LIMIT 50`, [now, presentSince(now)]);
      const tell = async (place: Place, isToldAway: boolean, message: Message): Promise<void> => {
        await manager.update(Place, { placeId: place.placeId }, { isToldAway });
        await ChannelService.queue(manager, await manager.findBy(Channel, { isActive: true }), message, null, now);
      };
      for (const place of await manager.findBy(Place, { isToldAway: true, seenAt: MoreThan(presentSince(now)) })) await tell(place, false, backMessage(place.name, placesLink()));
      if (isSettled) for (const place of await manager.findBy(Place, { isToldAway: false, seenAt: LessThan(new Date(now.getTime() - SILENT_MS)) })) await tell(place, true, awayMessage(place.name, placesLink()));
    });
  }

  static async tidy(now = new Date()): Promise<void> {
    const checks = await systemRepository(PlaceCheck);
    await checks.delete({ askedAt: LessThan(new Date(now.getTime() - KEEP_MS)) });
    await checks.delete({ answeredAt: IsNull(), askedAt: LessThan(new Date(now.getTime() - 3_600_000)) });
  }

  /** How one watch looks from each place. */
  static async views(watchId: string, now = new Date()): Promise<PlaceView[]> {
    const manager = (await systemDataSource()).manager;
    const places = await this.list(now);
    const rows: { placeId: string; medianMs: number | null; checks: number; failures: number }[] = await manager.query(
      `SELECT "placeId", round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "totalMs") FILTER (WHERE "checkResult" IN ('OK', 'SLOW')))::int AS "medianMs",
         count(*)::int AS checks, count(*) FILTER (WHERE "checkResult" = 'FAILED')::int AS failures
       FROM "place_check" WHERE "watchId" = $1 AND "askedAt" > $2 AND "checkResult" IN ('OK', 'SLOW', 'FAILED') GROUP BY "placeId"`, [watchId, new Date(now.getTime() - DAY_MS)]);
    return Promise.all(places.map(async ({ placeId, name, isAway }) => {
      const last = await manager.findOne(PlaceCheck, { where: { watchId, placeId, answeredAt: Not(IsNull()) }, order: { askedAt: 'DESC' } });
      const { medianMs = null, checks = 0, failures = 0 } = rows.find((row) => row.placeId === placeId) ?? {};
      return { placeId, name, isAway, lastAt: last?.answeredAt?.toISOString() ?? null, lastResult: last?.checkResult ?? null, lastDetail: last?.detail ?? null, medianMs, checks, failures };
    }));
  }
}
