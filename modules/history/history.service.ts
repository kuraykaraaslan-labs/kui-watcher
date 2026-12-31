import 'server-only';
import { In, IsNull, MoreThan, MoreThanOrEqual, type EntityManager } from 'typeorm';
import { hideQuery } from '@/libs/hide';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { Incident } from '@/modules/incident/entities/Incident';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { REASONS } from '@/modules/watch/watch.messages';
import { CheckDay } from './entities/CheckDay';
import { WatchSpan } from './entities/WatchSpan';
import { csv, DAY_MS, dayOf, lastDays, sumUp, uptimeOf } from './history.decide';
import { WINDOWS, type DayRow, type History, type Span, type SpanKind, type Speed } from './history.types';

const DAYS_SHOWN = 90;
const KEEP_HOURS_DAYS = 90;
/** Exact, from the checks themselves. For more days it comes from the days. */
const EXACT_DAYS = 7;
const NO_SPEED: Speed = { medianMs: null, p95Ms: null };

export default class HistoryService {
  /** Writes down what the watch is now, and since when. Nothing happens if that is known already. */
  static async note(manager: EntityManager, watchId: string, kind: SpanKind, since: Date, plannedUntil: Date | null = null): Promise<void> {
    const open = await manager.findOneBy(WatchSpan, { watchId, until: IsNull() });
    if (open?.kind === kind) return;
    await this.cut(manager, watchId, since);
    await manager.insert(WatchSpan, { watchId, kind, since, plannedUntil });
  }

  /** The watcher was away: what it was in that time nobody knows. Afterwards it is what `note` says next. */
  static async noteGap(manager: EntityManager, watchId: string, from: Date): Promise<void> {
    await this.note(manager, watchId, 'UNKNOWN', from);
  }

  /** Nothing is asked any more: paused, or sent to another address. "Down" begins at the first failure, so what was written since then goes too. */
  static async cut(manager: EntityManager, watchId: string, at: Date): Promise<void> {
    await manager.delete(WatchSpan, { watchId, since: MoreThanOrEqual(at) });
    await manager.query('UPDATE "watch_span" SET "until" = $2 WHERE "watchId" = $1 AND ("until" IS NULL OR "until" > $2)', [watchId, at]);
  }

  static async plannedUntil(manager: EntityManager, { siteId }: Watch, now: Date): Promise<Date | null> {
    const [site]: { tags: string[] }[] = await manager.query('SELECT "tags" FROM "site" WHERE "siteId" = $1', [siteId]);
    return MaintenanceService.until(manager, site?.tags ?? [], now);
  }

  /** Response times by hour and day. The last two of each are made again, because they were not over the last time; after a longer pause, more. */
  static async summarize(now = new Date()): Promise<void> {
    const source = await systemDataSource();
    for (const [table, unit, least] of [['check_hour', 'hour', 2 * 3_600_000], ['check_day', 'day', 2 * DAY_MS]] as const) {
      const [row]: { last: Date | null }[] = await source.query(`SELECT max("startsAt") AS last FROM "${table}"`);
      const from = new Date(Math.min(row?.last?.getTime() ?? 0, now.getTime() - least));
      await source.query(
        `INSERT INTO "${table}" ("watchId", "startsAt", "checks", "failures", "medianMs", "p95Ms")
         SELECT "watchId", date_trunc('${unit}', "startedAt", 'UTC'), count(*), count(*) FILTER (WHERE "checkResult" = 'FAILED'),
           round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "totalMs") FILTER (WHERE "checkResult" IN ('OK', 'SLOW'))), round(percentile_cont(0.95) WITHIN GROUP (ORDER BY "totalMs") FILTER (WHERE "checkResult" IN ('OK', 'SLOW')))
         FROM "check" WHERE "startedAt" >= date_trunc('${unit}', $1::timestamptz, 'UTC') AND "checkResult" <> 'NOT_MEASURED' GROUP BY 1, 2
         ON CONFLICT ("watchId", "startsAt") DO UPDATE SET "checks" = excluded."checks", "failures" = excluded."failures", "medianMs" = excluded."medianMs", "p95Ms" = excluded."p95Ms"`, [from]);
    }
    await source.query('DELETE FROM "check_hour" WHERE "startsAt" < $1', [new Date(now.getTime() - KEEP_HOURS_DAYS * DAY_MS)]);
  }

  /** By watch, everything that reaches into the time after `from`. */
  static async spans(watchIds: string[], from: Date): Promise<Map<string, Span[]>> {
    const found = new Map<string, Span[]>(watchIds.map((watchId) => [watchId, []]));
    if (watchIds.length === 0) return found;
    const rows = await (await systemRepository(WatchSpan)).find({ where: [{ watchId: In(watchIds), until: IsNull() }, { watchId: In(watchIds), until: MoreThan(from) }], order: { since: 'ASC' } });
    for (const row of rows) found.get(row.watchId)!.push(row);
    return found;
  }

  private static async speed(watchId: string, days: number, now: Date): Promise<Speed> {
    const from = new Date(now.getTime() - days * DAY_MS);
    const source = await systemDataSource();
    const [row]: Speed[] = days <= EXACT_DAYS
      ? await source.query(`SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "totalMs"))::int AS "medianMs", round(percentile_cont(0.95) WITHIN GROUP (ORDER BY "totalMs"))::int AS "p95Ms" FROM "check" WHERE "watchId" = $1 AND "startedAt" > $2 AND "checkResult" IN ('OK', 'SLOW')`, [watchId, from])
      // The middle of the days, not of all checks: near enough, and it needs 365 rows instead of a million.
      : await source.query(`SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "medianMs"))::int AS "medianMs", round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "p95Ms"))::int AS "p95Ms" FROM "check_day" WHERE "watchId" = $1 AND "startsAt" > $2`, [watchId, from]);
    return row ?? NO_SPEED;
  }

  static async history(watchId: string, now = new Date(), count = DAYS_SHOWN): Promise<History> {
    const spans = (await this.spans([watchId], new Date(now.getTime() - 366 * DAY_MS))).get(watchId)!;
    const windows = await Promise.all(WINDOWS.map(async (days) => { const sums = sumUp(spans, new Date(now.getTime() - days * DAY_MS), now); return { days, ...sums, uptime: uptimeOf(sums), ...await this.speed(watchId, days, now) }; }));
    const starts = lastDays(count, now);
    const speeds = new Map((await (await systemRepository(CheckDay)).findBy({ watchId, startsAt: MoreThanOrEqual(starts[0]!) })).map((row) => [dayOf(row.startsAt), row]));
    const days: DayRow[] = starts.map((start) => {
      const sums = sumUp(spans, start, new Date(Math.min(start.getTime() + DAY_MS, now.getTime())));
      const { medianMs, p95Ms } = speeds.get(dayOf(start)) ?? NO_SPEED;
      return { day: dayOf(start), ...sums, uptime: uptimeOf(sums), medianMs, p95Ms };
    });
    return { windows, days };
  }

  static async daysAsCsv(watchId: string, now = new Date()): Promise<string> {
    const { days } = await this.history(watchId, now, 365);
    const seconds = (ms: number): number => Math.round(ms / 1000);
    return csv([['Day (UTC)', 'Uptime %', 'Up s', 'Down s', 'Maintenance s', 'Not measured s', 'Median ms', '95th percentile ms'],
      ...days.filter(({ upMs, downMs, plannedMs, unknownMs }) => upMs + downMs + plannedMs + unknownMs > 0)
        .map(({ day, uptime, upMs, downMs, plannedMs, unknownMs, medianMs, p95Ms }) => [day, uptime === null ? null : Number((uptime * 100).toFixed(5)), seconds(upMs), seconds(downMs), seconds(plannedMs), seconds(unknownMs), medianMs, p95Ms])]);
  }

  static async incidentsAsCsv(isKey = false): Promise<string> {
    const incidents = await (await systemRepository(Incident)).find({ relations: { watches: true }, order: { openedAt: 'DESC' }, take: 5_000 });
    return csv([['Incident', 'Site', 'Watch', 'Address', 'Down since', 'Up since', 'Reason', 'Detail', 'Note'],
      ...incidents.flatMap(({ incidentId, note, watches }) => watches.map(({ siteName, watchName, url, downSince, upSince, reason, detail }) => [incidentId, siteName, watchName, isKey ? hideQuery(url) : url, downSince.toISOString(), upSince?.toISOString() ?? null, reason ? REASONS[reason] : null, detail, note]))]);
  }
}
