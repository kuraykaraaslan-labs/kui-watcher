import 'server-only';
import { IsNull, type EntityManager } from 'typeorm';
import { systemDataSource } from '@/libs/typeorm';
import type { FactLook } from '@/modules/fact/fact.keeper';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';
import type { Watch } from '@/modules/watch/entities/Watch';
import { Host } from './entities/Host';
import { judgeHost, type Past } from './host.decide';
import HostMessages from './host.messages';
import { digestState } from './host.state.keeper';
import { topicOf } from './host.topics';
import { SILENT_SECONDS } from './host.types';

const SILENT_MS = SILENT_SECONDS * 1000;
/** A report makes everything due at once. This is only for when none comes. */
const AFTER_SILENCE_MS = SILENT_MS + 10_000;
const AGAIN_MS = 60_000;

/** `isSure`: this one look is enough. `since`: when it began, if that was before the look. */
export type HostLook = FactLook & { isSure: boolean; since?: Date };

export async function digestHost(watch: Watch, now: Date, plannedAt: Date, lateMs: number): Promise<HostLook> {
  const manager = (await systemDataSource()).manager;
  const { topic, limits } = watch.health!;
  const host = await manager.findOneByOrFail(Host, { hostId: watch.hostId! });
  const { seenAt, latest } = host;
  const base = { ms: null, shown: [], isSure: true };
  const isSilent = !seenAt || now.getTime() - seenAt.getTime() > SILENT_MS;
  const nextAt = isSilent ? new Date(now.getTime() + AGAIN_MS) : new Date(seenAt.getTime() + (topic === 'REPORTS' ? SILENT_MS + 1_000 : AFTER_SILENCE_MS));
  if (topic === 'REPORTS') {
    if (!seenAt) return { ...base, verdict: null, unknown: { reason: 'NO_REPORT', detail: HostMessages.NEVER }, nextAt };
    if (!isSilent) return { ...base, verdict: { result: 'OK', reason: null, detail: null }, nextAt, ...(watch.watchState === 'DOWN' ? { apply: (inside: EntityManager) => explain(inside, watch, host, now) } : {}) };
    // Whoever was away himself cannot say that nobody reported.
    if (watch.watchState !== 'DOWN' && now.getTime() - plannedAt.getTime() > lateMs) return { ...base, verdict: null, unknown: { reason: 'WATCHER_AWAY', detail: HostMessages.WE_WERE_AWAY }, nextAt };
    const [counts]: { all: number; silent: number }[] = await manager.query(`SELECT count(*)::int AS "all", count(*) FILTER (WHERE "seenAt" < $1)::int AS "silent" FROM "host" WHERE "seenAt" IS NOT NULL`, [new Date(now.getTime() - SILENT_MS)]);
    return { ...base, verdict: { result: 'FAILED', reason: 'SILENT', detail: counts!.all > 1 && counts!.silent === counts!.all ? HostMessages.ALL_SILENT : HostMessages.SILENT }, since: seenAt, nextAt };
  }
  if (topicOf(topic)?.kind === 'STATE') return digestState(manager, watch, host, isSilent, now, nextAt);
  if (isSilent || !latest) return { ...base, verdict: null, unknown: { reason: 'NO_REPORT', detail: seenAt ? HostMessages.NOTHING_NEW : HostMessages.NEVER }, nextAt };
  const { verdict, unknown, isSure } = await judgeHost(topic, latest, limits, pastOf(manager, host.hostId, new Date(latest.at)), ['SLOW', 'SUSPECT', 'DOWN'].includes(watch.watchState), now);
  return { ...base, verdict, unknown, isSure, nextAt };
}

/** Its values from before, as `judgeHost` asks for them. */
function pastOf(manager: EntityManager, hostId: string, end: Date): Past {
  const from = (seconds: number): Date => new Date(end.getTime() - seconds * 1000);
  return {
    range: async (key, minutes) => {
      const [row]: { min: number | null; max: number | null; first: Date | null; n: number }[] = await manager.query(
        `SELECT min(("values"->>$2)::float8) AS min, max(("values"->>$2)::float8) AS max, min("at") AS first, count(*)::int AS n FROM "host_report" WHERE "hostId" = $1 AND "at" >= $3 AND "at" <= $4 AND "values" ? $2`, [hostId, key, from(minutes * 60), end]);
      // Nearly the whole time has to be known, or a server that just started would be judged by its first minute.
      return row!.first && row!.n >= 3 && row!.first <= from(minutes * 60 - Math.max(90, minutes * 6)) ? { min: row!.min!, max: row!.max! } : null;
    },
    growth: async (key) => {
      const [row]: { quick: number | null; quickN: number; steady: number | null; fit: number | null; first: Date | null }[] = await manager.query(
        `SELECT regr_slope(v, t) FILTER (WHERE "at" >= $4) AS quick, (count(*) FILTER (WHERE "at" >= $4))::int AS "quickN", regr_slope(v, t) AS steady, regr_r2(v, t) AS fit, min("at") AS first
         FROM (SELECT "at", extract(epoch FROM "at" - $3::timestamptz)::float8 AS t, ("values"->>$2)::float8 AS v FROM "host_report" WHERE "hostId" = $1 AND "at" >= $5 AND "at" <= $3 AND "values" ? $2) AS known`, [hostId, key, end, from(600), from(86_400)]);
      const { quick, quickN, steady, fit, first } = row!;
      return { quick: quickN >= 4 ? quick : null, steady: first && first <= from(43_200) && (fit ?? 0) > 0.8 ? steady : null };
    },
    usual: async (key) => {
      const [row]: { usual: number | null; n: number }[] = await manager.query(`SELECT avg(("values"->$2->>1)::float8) AS usual, count(*)::int AS n FROM "host_summary" WHERE "hostId" = $1 AND "unit" = 'HOUR' AND "startsAt" >= $3 AND "values" ? $2`, [hostId, key, from(7 * 86_400)]);
      return row!.n >= 24 ? row!.usual : null;
    },
    restarts: async () => {
      const [row]: { values: Record<string, number> }[] = await manager.query('SELECT "values" FROM "host_report" WHERE "hostId" = $1 AND "at" >= $2 AND "at" < $3 ORDER BY "at" LIMIT 1', [hostId, from(600), end]);
      return row ? Object.fromEntries(Object.entries(row.values).flatMap(([key, count]) => (key.startsWith('again:') ? [[key.slice('again:'.length), count]] : []))) : null;
    },
  };
}

/** Back after a silence: was it off, or only without a way to us? What it kept meanwhile has arrived by now. */
async function explain(manager: EntityManager, { watchId }: Watch, { hostId, upSince }: Host, now: Date): Promise<void> {
  const open = await manager.findOneBy(IncidentWatch, { watchId, upSince: IsNull() });
  if (!open) return;
  const [row]: { n: number }[] = await manager.query(`SELECT count(DISTINCT date_trunc('minute', "at"))::int AS n FROM "host_report" WHERE "hostId" = $1 AND "at" > $2 AND "at" < $3`, [hostId, new Date(open.downSince.getTime() + 5_000), new Date(now.getTime() - 60_000)]);
  const minutes = (now.getTime() - open.downSince.getTime()) / 60_000 - 1;
  const detail = upSince && upSince > open.downSince ? HostMessages.WAS_OFF(upSince) : row!.n >= minutes / 2 ? HostMessages.NO_NETWORK : HostMessages.AGENT_STOOD;
  await manager.update(IncidentWatch, { incidentWatchId: open.incidentWatchId }, { detail });
}
