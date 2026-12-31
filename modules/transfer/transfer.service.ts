import 'server-only';
import { IsNull, type EntityManager } from 'typeorm';
import type { z } from 'zod';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { Channel } from '@/modules/channel/entities/Channel';
import { FactWatchDTO, type FactWatchForm } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import type { FactKind } from '@/modules/fact/fact.types';
import { PageWatchDTO, type PageWatchForm } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import { Site } from '@/modules/site/entities/Site';
import { SourceWatchDTO, type SourceWatchForm } from '@/modules/source/source.dto';
import SourceService from '@/modules/source/source.service';
import type { SourceKind } from '@/modules/source/source.types';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO, type WatchSettingsForm } from '@/modules/watch/watch.dto';
import { openHeaders } from '@/modules/watch/watch.headers';
import WatchService from '@/modules/watch/watch.service';
import { FILE_VERSION, type ImportResult, type TransferFile, type TransferWatch } from './transfer.types';

const LOCK = 7_301_003;
type Common = Pick<WatchSettingsForm, 'name' | 'rhythm' | 'intervalSeconds' | 'schedule' | 'timeZone'>;

/** As it would be entered in the form of its kind. */
function formOf(watch: Watch, withSecrets: boolean): Record<string, unknown> {
  const { name, intervalSeconds, schedule, timeZone, url, watchKind, page, source, fact, settings, headerNames } = watch;
  const common: Common = schedule ? { name, rhythm: 'TIMES', schedule, timeZone: timeZone! } : { name, rhythm: 'INTERVAL', intervalSeconds: intervalSeconds! };
  if (page) return { ...common, url, ...page } satisfies PageWatchForm;
  if (source) return { ...common, url, watchKind: watchKind as SourceKind, ...source } satisfies SourceWatchForm;
  if (fact) return { ...common, watchKind: watchKind as FactKind, ...fact, selectors: (fact.selectors ?? []).join(' ') } satisfies FactWatchForm;
  const headers = withSecrets ? Object.entries(openHeaders(watch)).map(([header, value]) => ({ name: header, value })) : headerNames.map((header) => ({ name: header, value: null }));
  return { ...common, url, ...settings, headers } satisfies WatchSettingsForm;
}
const keyOf = (site: string, { watchKind, url }: Pick<Watch, 'watchKind' | 'url'>, name: unknown): string => JSON.stringify([site, watchKind, url, name]);

export default class TransferService {
  // Those of our own servers are not in the file: they belong to an agent, whose token is shown only once.
  /** Without secrets the values of headers stay here, and jobs get another address in the other installation. */
  static async export(withSecrets: boolean, userId: string, now = new Date()): Promise<TransferFile> {
    const sites = await (await systemRepository(Site)).find({ order: { name: 'ASC' } });
    const watches = await (await systemRepository(Watch)).find({ relations: { site: true }, where: { hostId: IsNull() }, order: { site: { name: 'ASC' }, createdAt: 'ASC', watchId: 'ASC' } });
    const channels = new Map((await (await systemRepository(Channel)).find()).map(({ channelId, name }) => [channelId, name]));
    if (withSecrets) await AuditLogService.record({ userId, action: 'WATCHES_EXPORTED', target: `${watches.length} watches` });
    return {
      kind: 'kui-watcher', version: FILE_VERSION, exportedAt: now.toISOString(), sites: sites.map(({ name, tags, steps, notes }) => ({ name, tags, steps, notes })),
      watches: watches.map((watch) => ({
        id: watch.watchId, site: watch.site.name, watchKind: watch.watchKind as TransferWatch['watchKind'], url: watch.url, isPaused: watch.isPaused, dependsOn: watch.dependsOnId,
        channels: watch.channelIds && watch.channelIds.flatMap((id) => channels.get(id) ?? []), settings: formOf(watch, withSecrets), beatSecret: withSecrets ? FactService.beatSecretOf(watch) : null,
      })),
    };
  }

  /** All or nothing. What is there already stays as it is, so the same file can be read twice. */
  static async import({ sites, watches }: TransferFile, userId: string, now = new Date()): Promise<ImportResult> {
    return (await systemDataSource()).transaction(async (manager) => {
      // Each of them holds a connection and much memory, so there is one at a time.
      const [{ isFree }] = await manager.query('SELECT pg_try_advisory_xact_lock($1) AS "isFree"', [LOCK]) as [{ isFree: boolean }];
      if (!isFree) throw new AppError('Another import is running. Try again when it is done.', 409);
      const result: ImportResult = { added: 0, skipped: [], needHeaders: [], newJobs: [], missingChannels: [] };
      for (const { name, tags, steps, notes } of sites) {
        const siteId = await WatchService.siteFor(manager, name, tags);
        // What was written here already stays.
        await manager.update(Site, { siteId, steps: '', notes: '' }, { steps, notes });
      }
      const present = new Map((await manager.find(Watch, { relations: { site: true } })).map((watch) => [keyOf(watch.site.name, watch, watch.name), watch.watchId]));
      const channels = new Map((await manager.find(Channel)).map(({ channelId, name }) => [name, channelId]));
      const [ids, added] = [new Map<string, string>(), [] as TransferWatch[]];
      for (const watch of watches) {
        const title = `${watch.site}, ${String(watch.settings.name)}`;
        const known = present.get(keyOf(watch.site, watch, watch.settings.name));
        if (known) { ids.set(watch.id, known); result.skipped.push(title); continue; }
        const found = watch.channels?.flatMap((name) => channels.get(name) ?? []) ?? null;
        result.missingChannels.push(...(watch.channels ?? []).filter((name) => !channels.has(name)));
        // If none of them is here, those whose tags fit are better than nobody. An empty list was meant as "nobody".
        const watchId = await this.insert(manager, watch, title, found && found.length === 0 && watch.channels!.length > 0 ? null : found, now, result);
        ids.set(watch.id, watchId);
        added.push(watch);
      }
      for (const { id, dependsOn } of added) {
        const [watchId, dependsOnId] = [ids.get(id)!, dependsOn && ids.get(dependsOn)];
        if (!dependsOnId) continue;
        await manager.update(Watch, { watchId }, { dependsOnId });
      }
      await WatchService.refuseRings(manager);
      result.added = added.length;
      result.missingChannels = [...new Set(result.missingChannels)];
      await AuditLogService.record({ userId, action: 'WATCHES_IMPORTED', target: `${result.added} watches`, detail: `${result.skipped.length} were there already` }, manager);
      return result;
    });
  }

  private static async insert(manager: EntityManager, watch: TransferWatch, title: string, channelIds: string[] | null, now: Date, result: ImportResult): Promise<string> {
    const { watchKind, site, isPaused, beatSecret } = watch;
    const settings: Record<string, unknown> = { ...watch.settings, watchKind, siteName: site, channelIds, dependsOnId: null };
    const read = <T extends z.ZodType>(schema: T): z.output<T> => {
      const { success, data, error } = schema.safeParse(settings);
      if (success) return data;
      const { path, message } = error.issues[0]!;
      throw new AppError(`Nothing was imported. ${title}: ${path.join('.')}: ${message}`, 400);
    };
    const pause = async (watchId: string): Promise<string> => { await manager.update(Watch, { watchId }, { isPaused: true, nextCheckAt: null }); return watchId; };
    switch (watchKind) {
      case 'HTTP': {
        const input = read(WatchSettingsDTO);
        const empty = input.headers.flatMap(({ name, value }) => (value === null ? [name] : []));
        const siteId = await WatchService.siteFor(manager, site);
        const watchId = await WatchService.insert(manager, siteId, { ...input, headers: input.headers.map(({ name, value }) => ({ name, value: value ?? '' })) }, now);
        if (empty.length > 0) result.needHeaders.push({ title, headers: empty });
        // Without its headers it would fail and wake somebody.
        return isPaused || empty.length > 0 ? pause(watchId) : watchId;
      }
      case 'PAGE': { const watchId = await PageService.insert(manager, read(PageWatchDTO), now); return isPaused ? pause(watchId) : watchId; }
      case 'FEED': case 'SITEMAP': case 'VALUE': case 'FILE': case 'RELEASE': { const watchId = await SourceService.insert(manager, read(SourceWatchDTO), now); return isPaused ? pause(watchId) : watchId; }
      default: {
        const isKept = beatSecret !== null && !(await manager.existsBy(Watch, { beatHash: hashToken(beatSecret) }));
        const watchId = await FactService.insert(manager, read(FactWatchDTO), now, isKept ? beatSecret : randomToken());
        if (watchKind === 'HEARTBEAT' && !isKept) result.newJobs.push(title);
        return isPaused ? pause(watchId) : watchId;
      }
    }
  }
}
