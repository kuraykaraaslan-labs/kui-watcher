import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { decryptSecret, encryptSecret, hashToken, randomToken } from '@/libs/crypto';
import { serverEnv } from '@/libs/env.server';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import HistoryService from '@/modules/history/history.service';
import IncidentService from '@/modules/incident/incident.service';
import { HTTP } from '@/modules/page/page.decide';
import { Watch } from '@/modules/watch/entities/Watch';
import WatchMessages, { REASONS } from '@/modules/watch/watch.messages';
import { firstRegular } from '@/modules/watch/watch.schedule';
import WatchService, { rhythmOf } from '@/modules/watch/watch.service';
import { tidyHost, type FactTryResult, type FactWatchInput, type TryFactInput } from './fact.dto';
import { lookAtFact } from './fact.keeper';
import FactMessages from './fact.messages';
import { FactMemorySchema, type BeatEvent, type FactKind, type FactSettings } from './fact.types';

/** Fields of other kinds are emptied, so that nothing old takes effect later. */
function settingsOf({ watchKind, host, port, greeting, recordType, expected, selectors, isExact, graceSeconds }: TryFactInput): FactSettings {
  const isDns = watchKind === 'DNS';
  return { host: watchKind === 'HEARTBEAT' ? '' : tidyHost(host)!, port, greeting: watchKind === 'TCP' ? greeting : '', recordType, expected: isDns || watchKind === 'MAIL' ? expected : [], selectors: watchKind === 'MAIL' ? selectors : [], isExact: isDns && isExact, graceSeconds };
}
/** What stands where other watches have their address. */
const shownAs = (kind: FactKind, { host, port, recordType }: FactSettings): string =>
  kind === 'HEARTBEAT' ? 'A job that calls by itself' : kind === 'DNS' ? `${recordType} ${host}` : kind === 'DOMAIN' ? host : kind === 'MAIL' ? `Mail of ${host}` : `${host.includes(':') ? `[${host}]` : host}:${port}`;
const contextOf = (watchId: string): string => `watch:${watchId}:beat`;

export default class FactService {
  /** What a check would find now. Stores nothing. */
  static async try(input: TryFactInput): Promise<FactTryResult> {
    if (input.watchKind === 'HEARTBEAT') return { problem: null, shown: [], ms: null };
    const { verdict, unknown, shown, ms } = await lookAtFact(input.watchKind, settingsOf(input)).catch((error: unknown) => {
      logger.error('A trial could not be made', error);
      throw new AppError(WatchMessages.FETCHER_AWAY, 503);
    });
    const reason = verdict ? verdict.reason : unknown!.reason;
    return { problem: reason && { title: REASONS[reason], detail: (verdict ? verdict.detail : unknown!.detail) ?? '' }, shown, ms };
  }

  static async add(input: FactWatchInput, userId: string, now = new Date()): Promise<string> {
    return (await systemDataSource()).transaction(async (manager) => {
      const watchId = await this.insert(manager, input, now);
      await WatchService.record(manager, userId, 'WATCH_ADDED', input.name, shownAs(input.watchKind, settingsOf(input)));
      return watchId;
    });
  }

  /** Inside the transaction of the caller. `secret`: of a job that calls already. */
  static async insert(manager: EntityManager, input: FactWatchInput, now = new Date(), secret = randomToken()): Promise<string> {
    const watchId = randomUUID();
    const [rhythm, fact] = [rhythmOf(input), settingsOf(input)];
    const isJob = input.watchKind === 'HEARTBEAT';
    const siteId = await WatchService.siteFor(manager, input.siteName || fact.host);
    await manager.insert(Watch, {
      watchId, siteId, name: input.name, watchKind: input.watchKind, url: shownAs(input.watchKind, fact), host: isJob ? watchId : fact.host, settings: HTTP, fact, ...rhythm, dependsOnId: input.dependsOnId, channelIds: input.channelIds,
      ...(isJob ? { beatHash: hashToken(secret), beatSecret: encryptSecret(secret, contextOf(watchId)), factMemory: FactMemorySchema.parse({ since: now.toISOString() }) } : {}),
      nextCheckAt: now, plannedAt: firstRegular(rhythm, watchId, now), stateSince: now,
    });
    return watchId;
  }

  static async change(watchId: string, input: FactWatchInput, userId: string, now = new Date()): Promise<void> {
    await WatchService.edit(watchId, async (watch, manager) => {
      if (!watch.fact || watch.watchKind !== input.watchKind) throw new AppError(WatchMessages.WRONG_KIND, 409);
      const [rhythm, fact] = [rhythmOf(input), settingsOf(input)];
      const url = shownAs(input.watchKind, fact);
      const isJob = input.watchKind === 'HEARTBEAT';
      const isElsewhere = watch.url !== url;
      await WatchService.refuseRing(manager, watchId, input.dependsOnId);
      if (isElsewhere) { await IncidentService.letGo(manager, watchId, now); await HistoryService.cut(manager, watchId, now); }
      await manager.update(Watch, { watchId }, {
        name: input.name, url, host: isJob ? watchId : fact.host, fact, ...rhythm, dependsOnId: input.dependsOnId, channelIds: input.channelIds, ...(watch.isPaused ? {} : { nextCheckAt: now }), plannedAt: firstRegular(rhythm, watchId, now), leaseId: null, leaseUntil: null,
        // With another rhythm a job gets its whole time again.
        // While it is down only a call helps: new settings are no sign of life.
        ...(isJob && watch.watchState !== 'DOWN' ? { factMemory: { ...FactMemorySchema.parse(watch.factMemory ?? {}), since: now.toISOString() } } : {}),
        ...(isElsewhere ? { factMemory: null, endsAt: null, warnedDays: null, watchState: 'NEW' as const, stateSince: now, streak: 0, isMeasured: true, lastReason: null, lastDetail: null, lastMs: null } : {}),
      });
      await WatchService.record(manager, userId, 'WATCH_CHANGED', input.name, url);
    });
  }

  /** The address that the job calls. It is a secret, but the owner needs it again on the next server. */
  static async beatAddress(watchId: string): Promise<string> {
    const watch = await (await systemRepository(Watch)).findOneBy({ watchId });
    if (!watch?.beatSecret) throw new AppError(WatchMessages.NOT_FOUND, 404);
    return `${serverEnv().PANEL_URL.replace(/\/$/, '')}/api/beat/${this.beatSecretOf(watch)}`;
  }
  /** Whoever knew the old address cannot call any more, and neither can the job until it knows the new one. */
  static async renewBeat(watchId: string, userId: string): Promise<string> {
    const secret = randomToken();
    await WatchService.edit(watchId, async (watch, manager) => {
      if (!watch.beatSecret) throw new AppError(WatchMessages.NOT_FOUND, 404);
      await manager.update(Watch, { watchId }, { beatHash: hashToken(secret), beatSecret: encryptSecret(secret, contextOf(watchId)) });
      await AuditLogService.record({ userId, action: 'BEAT_CHANGED', target: watch.name }, manager);
    });
    return this.beatAddress(watchId);
  }
  static beatSecretOf({ watchId, beatSecret }: Pick<Watch, 'watchId' | 'beatSecret'>): string | null {
    return beatSecret && decryptSecret(beatSecret, contextOf(watchId));
  }

  /** A job called. The worker looks at it within a second. */
  static async beat(secret: string, event: BeatEvent, now = new Date()): Promise<void> {
    const known = await (await systemRepository(Watch)).findOneBy({ beatHash: hashToken(secret) });
    if (!known) throw new AppError(FactMessages.NO_BEAT, 404);
    await WatchService.edit(known.watchId, async (watch, manager) => {
      // It may go on calling while it is paused; nobody asks then.
      if (watch.isPaused) return;
      const memory = FactMemorySchema.parse(watch.factMemory ?? {});
      const [time, started] = [now.toISOString(), memory.startedAt];
      const isEnd = event !== 'start' && started !== null && started > (memory.beatAt ?? '') && started > (memory.failedAt ?? '');
      const change = event === 'start' ? { startedAt: time } : { [event === 'fail' ? 'failedAt' : 'beatAt']: time, runMs: isEnd ? Math.min(2_147_483_647, now.getTime() - Date.parse(started)) : null };
      // Without its lease, a look that runs now cannot write over this.
      await manager.update(Watch, { watchId: watch.watchId }, { factMemory: { ...memory, ...change }, nextCheckAt: now, leaseId: null, leaseUntil: null });
    });
  }
}
