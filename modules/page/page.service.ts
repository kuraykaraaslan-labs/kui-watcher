import 'server-only';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import { unhidden } from '@/libs/hide';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { fetchThroughFetcher, isBrowserAlive, openInBrowser } from '@/modules/fetcher/fetcher.client';
import { selectorProblem } from '@/modules/fetcher/fetcher.read';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import { Watch } from '@/modules/watch/entities/Watch';
import WatchMessages, { REASONS } from '@/modules/watch/watch.messages';
import { firstRegular } from '@/modules/watch/watch.schedule';
import WatchService, { rhythmOf } from '@/modules/watch/watch.service';
import { PageChange } from './entities/PageChange';
import { PageSnapshot } from './entities/PageSnapshot';
import { compare } from './page.compare';
import { browserOrder, HTTP, judgePage, pageOrder } from './page.decide';
import { LOOK_LINES, type ListChangesInput, type LookInput, type LookResult, type PageWatchInput } from './page.dto';
import { snapshotLines } from './page.keeper';
import PageMessages from './page.messages';
import { exactPattern, learnNoise, patternFor, withoutNoise } from './page.noise';
import { Robots } from './page.robots';
import { SafePageChangeSchema, type ChangeRow, type PageSettings, type SafePageChange } from './page.types';

/** Between the looks that learn what always differs. */
const LEARN_WAIT_MS = 3_000;
const LEARN_LOOKS = 3;
/** A page with less text is probably filled by its scripts. */
const FEW_CHARS = 200;
/** So many lines beside a change are shown, to know where it is. */
const AROUND = 2;
const MOST_ROWS = 1_000;
const MOST_PATTERNS = 100;

const ask = (order: FetchOrder): Promise<FetchAnswer> => fetchThroughFetcher(order).catch((error: unknown) => {
  logger.error('A page could not be looked at', error);
  throw new AppError(PageMessages.FETCHER_AWAY, 503);
});
/** With the browser, if it is wanted. */
async function open(url: string, page: Pick<PageSettings, 'parts' | 'leaveOut' | 'browser'>, outline: boolean): Promise<FetchAnswer> {
  if (!page.browser) { const order = pageOrder(url, page, null); return ask({ ...order, read: { ...order.read, outline } }); }
  if (!await isBrowserAlive()) throw new AppError(PageMessages.BROWSER_AWAY, 503);
  const order = browserOrder(url, page, page.browser);
  return openInBrowser({ ...order, read: { ...order.read, outline } }).catch((error: unknown) => {
    logger.error('A page could not be opened in the browser', error);
    throw new AppError(PageMessages.BROWSER_AWAY, 503);
  });
}
const robots = new Robots(ask);

const settingsOf = ({ parts, leaveOut, ignore, rule, ruleText, ruleWords, tell, respectRobots, browser }: PageWatchInput): PageSettings => ({ parts, leaveOut, ignore, rule, ruleText, ruleWords, tell, respectRobots, browser });

function refuseSelectors({ parts, leaveOut, browser }: Pick<PageSettings, 'parts' | 'leaveOut' | 'browser'>): void {
  for (const selector of [...parts, ...leaveOut, ...[browser?.waitFor, browser?.clickAway, browser?.region].filter((text) => typeof text === 'string' && text !== '')] as string[]) {
    const problem = selectorProblem(selector);
    if (problem) throw new AppError(PageMessages.selector(selector, problem), 400);
  }
}

type ChangeOf = SafePageChange & { site: { siteId: string; name: string }; watch: { name: string; url: string; watchKind: string } };
const withPage = (change: PageChange): ChangeOf => ({ ...SafePageChangeSchema.parse(change), site: { siteId: change.watch.siteId, name: change.watch.site.name }, watch: { name: change.watch.name, url: change.watch.url, watchKind: change.watch.watchKind } });

export default class PageService {
  /** The same as a check would see, and stores nothing. */
  static async look({ url, parts, leaveOut, ignore, respectRobots, browser, learn }: LookInput): Promise<LookResult> {
    refuseSelectors({ parts, leaveOut, browser });
    const isAllowed = await robots.allows(url);
    const empty = { title: '', url, lines: [], lineCount: 0, outline: [], feeds: [], patterns: [], unstable: [], isAllowed, hasBrowser: Boolean(serverEnv().BROWSER_SOCKET), needsBrowser: false };
    if (respectRobots && !isAllowed) return { ...empty, problem: { title: REASONS.ROBOTS, detail: PageMessages.ROBOTS } };
    const reading = { parts, leaveOut, browser };
    const answer = await open(url, reading, true);
    const { page } = answer;
    const verdict = judgePage(answer, reading, null);
    const looks = page ? [withoutNoise(page.lines, ignore)] : [];
    for (let i = 1; learn && verdict.result === 'OK' && i < LEARN_LOOKS; i++) {
      await sleep(LEARN_WAIT_MS);
      const again = await open(url, reading, false);
      if (again.page && judgePage(again, reading, null).result === 'OK') looks.push(withoutNoise(again.page.lines, ignore));
    }
    return {
      ...empty, url: answer.url, title: page?.title ?? '', problem: verdict.reason && { title: REASONS[verdict.reason], detail: verdict.detail ?? '' },
      lines: looks[0]?.slice(0, LOOK_LINES).map((line) => line.slice(0, 1_000)) ?? [], lineCount: looks[0]?.length ?? 0, outline: page?.outline ?? [], feeds: page?.feeds ?? [], ...learnNoise(looks),
      needsBrowser: !browser && page !== null && answer.status === 200 && page.lines.join('').length < FEW_CHARS,
    };
  }

  static async add(input: PageWatchInput, userId: string): Promise<string> {
    return (await systemDataSource()).transaction(async (manager) => {
      const watchId = await this.insert(manager, input);
      await WatchService.record(manager, userId, 'WATCH_ADDED', input.name, input.url);
      return watchId;
    });
  }

  /** Inside the transaction of the caller. */
  static async insert(manager: EntityManager, input: PageWatchInput, now = new Date()): Promise<string> {
    refuseSelectors(input);
    const [watchId, rhythm] = [randomUUID(), rhythmOf(input)];
    const siteId = await WatchService.siteFor(manager, input.siteName || new URL(input.url).host);
    await manager.insert(Watch, { watchId, siteId, name: input.name, watchKind: 'PAGE', url: input.url, host: new URL(input.url).hostname, settings: HTTP, page: settingsOf(input), ...rhythm, channelIds: input.channelIds, nextCheckAt: now, plannedAt: firstRegular(rhythm, watchId, now), stateSince: now });
    return watchId;
  }

  static async change(watchId: string, given: PageWatchInput, userId: string, now = new Date()): Promise<void> {
    refuseSelectors(given);
    await WatchService.edit(watchId, async (watch, manager) => {
      if (watch.watchKind !== 'PAGE') throw new AppError(WatchMessages.WRONG_KIND, 409);
      const input = { ...given, url: unhidden(given.url, watch.url) };
      const [rhythm, page] = [rhythmOf(input), settingsOf(input)];
      const reading = ({ parts, leaveOut, browser }: PageSettings): string => JSON.stringify([parts, leaveOut, browser ?? null]);
      // Another text is wanted, so the old one is nothing to compare with. The changes of before stay.
      const isElsewhere = watch.url !== input.url || reading(watch.page!) !== reading(page);
      await manager.update(Watch, { watchId }, {
        name: input.name, url: input.url, host: new URL(input.url).hostname, page, ...rhythm, channelIds: input.channelIds, ...(watch.isPaused ? {} : { nextCheckAt: now }), plannedAt: firstRegular(rhythm, watchId, now), leaseId: null, leaseUntil: null,
        pageMemory: isElsewhere ? null : watch.pageMemory && { ...watch.pageMemory, settledHash: null, etag: null, lastModified: null },
        ...(isElsewhere ? { watchState: 'NEW' as const, stateSince: now, streak: 0, isMeasured: true, lastReason: null, lastDetail: null, lastMs: null } : {}),
      });
      if (isElsewhere && watch.pageMemory?.pendingId) await manager.delete(PageSnapshot, { snapshotId: watch.pageMemory.pendingId });
      await WatchService.record(manager, userId, 'WATCH_CHANGED', input.name, input.url);
    });
  }

  static async list({ page, limit, show, siteId, watchId }: ListChangesInput): Promise<{ items: ChangeOf[]; total: number; unread: number }> {
    const changes = await systemRepository(PageChange);
    const [rows, total] = await changes.findAndCount({
      where: { ...(show === 'UNREAD' ? { isRead: false } : show === 'KEPT' ? { isKept: true } : {}), ...(watchId ? { watchId } : {}), ...(siteId ? { watch: { siteId } } : {}) },
      relations: { watch: { site: true } }, order: { foundAt: 'DESC', changeId: 'DESC' }, skip: (page - 1) * limit, take: limit,
    });
    return { items: rows.map(withPage), total, unread: await changes.countBy({ isRead: false }) };
  }

  /** With the old and the new text side by side, as long as both are kept. */
  static async get(changeId: string): Promise<ChangeOf & { rows: ChangeRow[] | null; isCut: boolean; shots: { before: boolean; after: boolean } }> {
    const change = await this.find(changeId);
    const [{ before: hasBefore, after: hasAfter }] = await (await systemDataSource()).query(`SELECT EXISTS (SELECT 1 FROM "page_snapshot" WHERE "snapshotId" = $1 AND "shot" IS NOT NULL) AS before, EXISTS (SELECT 1 FROM "page_snapshot" WHERE "snapshotId" = $2 AND "shot" IS NOT NULL) AS after`, [change.beforeId, change.afterId]) as [{ before: boolean; after: boolean }];
    const shots = { before: hasBefore, after: hasAfter };
    const [before, after] = [await snapshotLines(change.beforeId), await snapshotLines(change.afterId)];
    if (!before || !after) return { ...withPage(change), rows: null, isCut: false, shots };
    const ignore = change.watch.page?.ignore ?? [];
    let texts = [before, after];
    try { texts = [withoutNoise(before, ignore), withoutNoise(after, ignore)]; } catch { /* A pattern that does not work is told by the watch itself. */ }
    const all = compare(texts[0]!, texts[1]!).rows;
    const rows = all.slice(0, MOST_ROWS).flatMap((row, index): ChangeRow[] => {
      if (row.kind !== 'SAME') {
        const side = (kind: 'ADDED' | 'REMOVED'): string => row.pieces.filter((piece) => piece.kind === 'SAME' || piece.kind === kind).map(({ text }) => text).join('');
        return [{ ...row, ignore: !change.watch.page ? null : row.kind === 'CHANGED' ? patternFor(side('REMOVED'), side('ADDED')) : exactPattern(side(row.kind)) }];
      }
      const same = (lines: string[], hidden = 0): ChangeRow => ({ kind: 'SAME', lines, hidden });
      const head = index === 0 ? [] : row.lines.slice(0, AROUND);
      const rest = row.lines.slice(head.length);
      const tail = index === all.length - 1 ? [] : rest.slice(-AROUND);
      const hidden = rest.length - tail.length;
      return [...(head.length > 0 ? [same(head)] : []), ...(hidden > 0 ? [same([], hidden)] : []), ...(tail.length > 0 ? [same(tail)] : [])];
    });
    return { ...withPage(change), rows, isCut: all.length > MOST_ROWS, shots };
  }

  /** How the page looked before or after. */
  static async shot(changeId: string, side: 'before' | 'after'): Promise<Buffer> {
    const change = await this.find(changeId);
    const snapshotId = side === 'before' ? change.beforeId : change.afterId;
    const row = snapshotId && await (await systemRepository(PageSnapshot)).findOne({ where: { snapshotId }, select: { snapshotId: true, shot: true } });
    if (!row || !row.shot) throw new AppError(PageMessages.NO_SHOT, 404);
    return row.shot;
  }

  static async mark(changeId: string, marks: { isRead?: boolean; isKept?: boolean }): Promise<void> {
    const { affected } = await (await systemRepository(PageChange)).update({ changeId }, { ...marks, changeId });
    if (affected !== 1) throw new AppError(PageMessages.NOT_FOUND, 404);
  }

  static async readAll(siteId: string | null): Promise<void> {
    await (await systemDataSource()).query(`UPDATE "page_change" SET "isRead" = true WHERE NOT "isRead" AND ($1::uuid IS NULL OR "watchId" IN (SELECT "watchId" FROM "watch" WHERE "siteId" = $1))`, [siteId]);
  }

  /** From now on. The change itself counts as read. */
  static async ignore(changeId: string, pattern: string, userId: string): Promise<void> {
    const { watchId } = await this.find(changeId);
    await WatchService.edit(watchId, async (watch, manager) => {
      const { page } = watch;
      if (!page) throw new AppError(WatchMessages.WRONG_KIND, 409);
      if (page.ignore.length >= MOST_PATTERNS) throw new AppError(PageMessages.TOO_MANY_PATTERNS, 409);
      await manager.update(Watch, { watchId }, { page: { ...page, ignore: [...new Set([...page.ignore, pattern])] }, pageMemory: watch.pageMemory && { ...watch.pageMemory, settledHash: null, etag: null, lastModified: null }, leaseId: null, leaseUntil: null });
      await manager.update(PageChange, { changeId }, { isRead: true });
      await WatchService.record(manager, userId, 'WATCH_CHANGED', watch.name, watch.url);
    });
  }

  private static async find(changeId: string): Promise<PageChange> {
    const change = await (await systemRepository(PageChange)).findOne({ where: { changeId }, relations: { watch: { site: true } } });
    if (!change) throw new AppError(PageMessages.NOT_FOUND, 404);
    return change;
  }
}
