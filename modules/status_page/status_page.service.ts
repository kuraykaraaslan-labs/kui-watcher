import 'server-only';
import { randomUUID } from 'node:crypto';
import { In, IsNull, MoreThan, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { withoutQuery } from '@/libs/hide';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { DAY_MS, dayOf, lastDays, percent, sumUp, uptimeOf } from '@/modules/history/history.decide';
import HistoryService from '@/modules/history/history.service';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';
import { Maintenance } from '@/modules/maintenance/entities/Maintenance';
import { concerns, windowUntil } from '@/modules/maintenance/maintenance.window';
import { Watch } from '@/modules/watch/entities/Watch';
import { REASONS } from '@/modules/watch/watch.messages';
import { isPublished } from '@/modules/watch/watch.types';
import { StatusItem } from './entities/StatusItem';
import { StatusPage } from './entities/StatusPage';
import type { PublicIncident, PublicPage, PublicState, StatusPageInput, StatusPageRow } from './status_page.types';

const MESSAGES = { NOT_FOUND: 'This page no longer exists.', EXISTS: 'Another page has this address already.', WRONG_WATCH: 'One of the chosen watches cannot be shown on a status page.' } as const;
const DAYS = 90;
const INCIDENT_DAYS = 14;
const SOON_DAYS = 7;
/** Many strangers at once, for example during an outage, cost one question to the database. */
const FRESH_MS = 20_000;
const MOST_KEPT = 200;
type Kept = Map<string, { at: number; page: Promise<PublicPage | null> }>;
// On the process: Next.js loads this file for the pages and for the API, and what is not published any more must be gone from both.
const shared = globalThis as typeof globalThis & { statusPages?: Kept };
const kept: Kept = (shared.statusPages ??= new Map());

export default class StatusPageService {
  static async list(): Promise<StatusPageRow[]> {
    const rows = await (await systemRepository(StatusPage)).find({ relations: { items: true }, order: { createdAt: 'ASC', items: { position: 'ASC' } } });
    return rows.map(({ statusPageId, slug, title, isPublished: isOpen, showsAddresses, showsCauses, items }) => ({ statusPageId, slug, title, isPublished: isOpen, showsAddresses, showsCauses, items: items.map(({ watchId, label }) => ({ watchId, label })) }));
  }

  /** `statusPageId` null: a new one. */
  static async save(statusPageId: string | null, { items, ...page }: StatusPageInput, userId: string): Promise<string> {
    const id = statusPageId ?? randomUUID();
    await this.change(async (manager) => {
      if (statusPageId && (await manager.update(StatusPage, { statusPageId }, page)).affected !== 1) throw new AppError(MESSAGES.NOT_FOUND, 404);
      if (!statusPageId) await manager.insert(StatusPage, { statusPageId: id, ...page });
      const watches = await manager.findBy(Watch, { watchId: In(items.map(({ watchId }) => watchId)) });
      if (watches.length !== items.length || watches.some(({ watchKind }) => isPublished(watchKind))) throw new AppError(MESSAGES.WRONG_WATCH, 400);
      await manager.delete(StatusItem, { statusPageId: id });
      await manager.insert(StatusItem, items.map((item, position) => ({ ...item, statusPageId: id, position })));
      await AuditLogService.record({ userId, action: statusPageId ? 'STATUS_PAGE_CHANGED' : 'STATUS_PAGE_ADDED', target: page.title, detail: `/status/${page.slug}, ${page.isPublished ? 'published' : 'not published'}: ${items.map(({ label }) => label).join(', ')}`.slice(0, 1_000) }, manager);
    });
    return id;
  }

  static async remove(statusPageId: string, userId: string): Promise<void> {
    await this.change(async (manager) => {
      const page = await manager.findOneBy(StatusPage, { statusPageId });
      if (!page) throw new AppError(MESSAGES.NOT_FOUND, 404);
      await manager.delete(StatusPage, { statusPageId });
      await AuditLogService.record({ userId, action: 'STATUS_PAGE_REMOVED', target: page.title }, manager);
    });
  }

  private static async change(work: (manager: EntityManager) => Promise<void>): Promise<void> {
    await (await systemDataSource()).transaction(work).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(MESSAGES.EXISTS, 409) : error; });
    // What is not published any more must be gone at once.
    kept.clear();
  }

  /** For strangers. Null: there is no such page, or it is not published; both look the same. */
  static async open(slug: string, now = new Date()): Promise<PublicPage | null> {
    const known = kept.get(slug);
    if (known && now.getTime() - known.at < FRESH_MS) return known.page;
    // The oldest goes first. A name that does not exist is not kept, so asking for many of them pushes no page out for long.
    if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value!);
    const entry = { at: now.getTime(), page: this.make(slug, now) };
    kept.delete(slug);
    kept.set(slug, entry);
    const forget = (): void => { if (kept.get(slug) === entry) kept.delete(slug); };
    entry.page.then((page) => { if (!page) forget(); }, forget);
    return entry.page;
  }

  private static async make(slug: string, now: Date): Promise<PublicPage | null> {
    const page = await (await systemRepository(StatusPage)).findOne({ where: { slug, isPublished: true }, relations: { items: { watch: { site: true } } }, order: { items: { position: 'ASC' } } });
    if (!page) return null;
    const { title, showsAddresses, showsCauses, items } = page;
    const labels = new Map(items.map(({ watchId, label }) => [watchId, label]));
    const starts = lastDays(DAYS, now);
    const spans = await HistoryService.spans([...labels.keys()], starts[0]!);
    const planned = await (await systemRepository(Maintenance)).find();
    const untilOf = (tags: string[]): number => Math.max(0, ...planned.filter((row) => concerns(row.tags, tags)).flatMap((row) => windowUntil(row, now)?.getTime() ?? []));
    const stateOf = ({ isPaused, isMeasured, watchState, site }: Watch): PublicState => {
      if (isPaused || !isMeasured || watchState === 'NEW') return 'UNKNOWN';
      return watchState !== 'DOWN' ? 'UP' : untilOf(site.tags) > now.getTime() ? 'MAINTENANCE' : 'DOWN';
    };
    const ended = labels.size === 0 ? [] : await (await systemRepository(IncidentWatch)).find({
      where: [{ watchId: In([...labels.keys()]), downSince: MoreThan(new Date(now.getTime() - INCIDENT_DAYS * DAY_MS)) }, { watchId: In([...labels.keys()]), upSince: IsNull() }], order: { downSince: 'DESC' }, take: 200,
    });
    const incidents = new Map<string, PublicIncident>();
    for (const { incidentId, watchId, downSince, upSince, reason } of ended) {
      const [label, cause] = [labels.get(watchId!)!, showsCauses && reason ? REASONS[reason] : null];
      const known = incidents.get(incidentId) ?? { labels: [], since: downSince.toISOString(), until: upSince?.toISOString() ?? null, causes: [] };
      const until = known.until && upSince ? [known.until, upSince.toISOString()].sort()[1]! : null;
      incidents.set(incidentId, { labels: [...new Set([...known.labels, label])], since: [known.since, downSince.toISOString()].sort()[0]!, until, causes: [...new Set([...known.causes, ...(cause ? [cause] : [])])] });
    }
    const concerned = (tags: string[]): string[] => items.filter(({ watch }) => concerns(tags, watch.site.tags)).map(({ label }) => label);
    const maintenances = planned.flatMap((row) => {
      const [until, isSoon] = [windowUntil(row, now), row.startsAt && row.endsAt && row.startsAt > now && row.startsAt.getTime() < now.getTime() + SOON_DAYS * DAY_MS];
      const names = until || isSoon ? concerned(row.tags) : [];
      // Its name may say more than strangers should know.
      return names.length === 0 ? [] : [{ labels: names, from: until ? null : row.startsAt!.toISOString(), until: (until ?? row.endsAt!).toISOString() }];
    });
    return {
      title, incidents: [...incidents.values()], maintenances, madeAt: now.toISOString(),
      items: items.map(({ watchId, label, watch }) => {
        const own = spans.get(watchId)!;
        const days = starts.map((start) => {
          const sums = sumUp(own, start, new Date(Math.min(start.getTime() + DAY_MS, now.getTime())));
          const uptime = uptimeOf(sums);
          const state: PublicState = sums.downMs > 0 ? 'DOWN' : sums.plannedMs > 0 ? 'MAINTENANCE' : uptime === null ? 'UNKNOWN' : 'UP';
          return { day: dayOf(start), state, uptime: percent(uptime) };
        });
        return { label, state: stateOf(watch), uptime: percent(uptimeOf(sumUp(own, starts[0]!, now))), address: showsAddresses && watch.watchKind === 'HTTP' ? withoutQuery(watch.url) : null, days };
      }),
    };
  }
}
