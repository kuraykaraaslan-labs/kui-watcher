import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { unhidden } from '@/libs/hide';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { selectorProblem } from '@/modules/fetcher/fetcher.read';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import { HTTP } from '@/modules/page/page.decide';
import PageMessages from '@/modules/page/page.messages';
import { Robots } from '@/modules/page/page.robots';
import { Watch } from '@/modules/watch/entities/Watch';
import { tidyUrl } from '@/modules/watch/watch.dto';
import WatchMessages, { REASONS } from '@/modules/watch/watch.messages';
import { firstRegular } from '@/modules/watch/watch.schedule';
import WatchService, { rhythmOf } from '@/modules/watch/watch.service';
import { WatchValue } from './entities/WatchValue';
import { passes } from './source.decide';
import { tidyProject, type LookSourceInput, type SourceLookResult, type SourceWatchInput } from './source.dto';
import { addressOf, lookAt } from './source.keeper';
import type { SourceSettings, ValuePoint } from './source.types';

const SHOWN = 20;
const MOST_POINTS = 1_000;
const ask = (order: FetchOrder): Promise<FetchAnswer> => fetchThroughFetcher(order).catch((error: unknown) => {
  logger.error('A source could not be looked at', error);
  throw new AppError(PageMessages.FETCHER_AWAY, 503);
});
const robots = new Robots(ask);

/** Fields of other kinds are emptied, so that nothing old takes effect later. */
function settingsOf(input: LookSourceInput & Partial<Pick<SourceWatchInput, 'tell'>>): SourceSettings {
  const { watchKind, registry, project, level, hasPreReleases, only, without, path, selector, alarm, limit, decimal, respectRobots, tell = 'NOW' } = input;
  const [isValue, isRelease, isList] = [watchKind === 'VALUE', watchKind === 'RELEASE', watchKind === 'FEED' || watchKind === 'SITEMAP'];
  return {
    tell, respectRobots, only: isList ? only : [], without: isList ? without : [], path: isValue ? path : '', selector: isValue ? selector : '', alarm: isValue ? alarm : 'ANY', limit: isValue && alarm !== 'ANY' ? limit : null, decimal,
    registry, project: isRelease ? tidyProject(project, registry === 'NPM')! : '', level, hasPreReleases,
  };
}
const urlOf = (input: LookSourceInput, settings: SourceSettings): string => (input.watchKind === 'RELEASE' ? addressOf(settings) : tidyUrl(input.url)!);

function refuseSelector(selector: string): void {
  const problem = selector && selectorProblem(selector);
  if (problem) throw new AppError(PageMessages.selector(selector, problem), 400);
}

export default class SourceService {
  /** What a check would find now. Stores nothing. */
  static async look(input: LookSourceInput): Promise<SourceLookResult> {
    refuseSelector(input.selector);
    const settings = settingsOf(input);
    const url = urlOf(input, settings);
    // Feeds of versions are made for programs, so the file for crawlers is not about them.
    const isAllowed = input.watchKind === 'RELEASE' || await robots.allows(url);
    const nothing = { problem: null, isAllowed, title: '', lines: [], total: null, wanted: null, number: null };
    if (settings.respectRobots && !isAllowed) return { ...nothing, problem: { title: REASONS.ROBOTS, detail: PageMessages.ROBOTS } };
    const { verdict, seen } = await lookAt(input.watchKind, url, settings, null, ask, settings.respectRobots ? (one) => robots.allows(one) : undefined);
    if (!seen) return { ...nothing, problem: { title: REASONS[verdict.reason ?? 'BAD_ANSWER'], detail: verdict.detail ?? '' } };
    switch (seen.kind) {
      case 'ENTRIES': {
        const wanted = seen.entries.filter(({ title, text }) => passes(`${title}\n${text}`, settings));
        return { ...nothing, title: seen.title, lines: wanted.slice(0, SHOWN).map((entry) => entry.title || entry.url), total: seen.entries.length, wanted: wanted.length };
      }
      case 'URLS': {
        const wanted = seen.urls.filter((one) => passes(new URL(one).pathname + new URL(one).search, settings));
        return { ...nothing, lines: wanted.slice(0, SHOWN), total: seen.urls.length, wanted: wanted.length };
      }
      case 'VALUE': return { ...nothing, lines: [seen.text], number: seen.number };
      case 'FILE': return { ...nothing, title: `${seen.size} bytes`, lines: seen.lines?.slice(0, SHOWN) ?? [], total: seen.lines?.length ?? null };
    }
  }

  static async add(input: SourceWatchInput, userId: string): Promise<string> {
    return (await systemDataSource()).transaction(async (manager) => {
      const watchId = await this.insert(manager, input);
      await WatchService.record(manager, userId, 'WATCH_ADDED', input.name, urlOf(input, settingsOf(input)));
      return watchId;
    });
  }

  /** Inside the transaction of the caller. */
  static async insert(manager: EntityManager, input: SourceWatchInput, now = new Date()): Promise<string> {
    refuseSelector(input.selector);
    const watchId = randomUUID();
    const [rhythm, source] = [rhythmOf(input), settingsOf(input)];
    const url = urlOf(input, source);
    const siteId = await WatchService.siteFor(manager, input.siteName || source.project || new URL(url).host);
    await manager.insert(Watch, { watchId, siteId, name: input.name, watchKind: input.watchKind, url, host: new URL(url).hostname, settings: HTTP, source, ...rhythm, channelIds: input.channelIds, nextCheckAt: now, plannedAt: firstRegular(rhythm, watchId, now), stateSince: now });
    return watchId;
  }

  static async change(watchId: string, input: SourceWatchInput, userId: string, now = new Date()): Promise<void> {
    refuseSelector(input.selector);
    await WatchService.edit(watchId, async (watch, manager) => {
      if (!watch.source || watch.watchKind !== input.watchKind) throw new AppError(WatchMessages.WRONG_KIND, 409);
      const [rhythm, source] = [rhythmOf(input), settingsOf(input)];
      const url = unhidden(urlOf(input, source), watch.url);
      const reading = ({ path, selector, decimal }: SourceSettings): string => JSON.stringify([path, selector, decimal]);
      const isElsewhere = watch.url !== url || reading(watch.source) !== reading(source);
      await manager.update(Watch, { watchId }, {
        name: input.name, url, host: new URL(url).hostname, source, ...rhythm, channelIds: input.channelIds, ...(watch.isPaused ? {} : { nextCheckAt: now }), plannedAt: firstRegular(rhythm, watchId, now), leaseId: null, leaseUntil: null,
        // With another limit, crossing it is news again.
        pageMemory: isElsewhere ? null : watch.pageMemory && { ...watch.pageMemory, pending: null, isOver: false, etag: null, lastModified: null },
        ...(isElsewhere ? { watchState: 'NEW' as const, stateSince: now, streak: 0, isMeasured: true, lastReason: null, lastDetail: null, lastMs: null } : {}),
      });
      if (isElsewhere) await manager.delete(WatchValue, { watchId });
      await WatchService.record(manager, userId, 'WATCH_CHANGED', input.name, url);
    });
  }

  /** The course, the oldest first. */
  static async values(watchId: string): Promise<ValuePoint[]> {
    const rows = await (await systemRepository(WatchValue)).find({ where: { watchId }, order: { at: 'DESC' }, take: MOST_POINTS });
    return rows.reverse().map(({ at, value }) => ({ at: at.toISOString(), value }));
  }
}
