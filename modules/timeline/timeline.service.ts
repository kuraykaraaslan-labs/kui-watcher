import 'server-only';
import { In, type EntityManager } from 'typeorm';
import { systemDataSource } from '@/libs/typeorm';
import { Host } from '@/modules/host/entities/Host';
import { hostOf } from '@/modules/host/host.where';
import { Watch } from '@/modules/watch/entities/Watch';
import { rowOf, type Found } from './timeline.text';
import { GROUPS, type AroundRow, type ListTimelineInput, type TimelineKind, type TimelineRow } from './timeline.types';

const MINUTE_MS = 60_000;
const BEFORE_MS = 10 * MINUTE_MS;
/** An agent and a kui-deployer tell once a minute, so what was the cause can carry a slightly later time. */
const AFTER_MS = 2 * MINUTE_MS;
const MOST_AROUND = 50;

/** Everything that happened, from where it is kept anyway. Nothing is written down twice. */
const ALL = `
  SELECT 'deployment ' || "deploymentId" AS id, "startedAt" AS at, 'DEPLOYMENT' AS kind, "project" AS place, NULL::uuid AS "hostId", jsonb_build_object('number', "number", 'status', "status", 'commit', "commit", 'message', "message") AS data FROM "deployment"
  UNION ALL SELECT 'event ' || e."eventId", e."at", e."kind", h."name", e."hostId", jsonb_build_object('text', e."text", 'isNew', e."isNew") FROM "event" e JOIN "host" h USING ("hostId")
  UNION ALL SELECT 'agreed ' || a."agreedStateId", a."agreedAt", 'AGREED', h."name", a."hostId", jsonb_build_object('topic', a."topic", 'by', a."agreedBy", 'note', a."note") FROM "agreed_state" a JOIN "host" h USING ("hostId") WHERE a."agreedBy" IS NOT NULL
  UNION ALL SELECT 'down ' || i."incidentWatchId", i."downSince", 'DOWN', i."siteName", coalesce(w."hostId", s."hostId"), jsonb_build_object('incidentId', i."incidentId", 'watchName', i."watchName", 'reason', i."reason", 'detail', i."detail") FROM "incident_watch" i LEFT JOIN "watch" w USING ("watchId") LEFT JOIN "site" s USING ("siteId")
  UNION ALL SELECT 'up ' || i."incidentWatchId", i."upSince", 'UP', i."siteName", coalesce(w."hostId", s."hostId"), jsonb_build_object('incidentId', i."incidentId", 'watchName', i."watchName") FROM "incident_watch" i LEFT JOIN "watch" w USING ("watchId") LEFT JOIN "site" s USING ("siteId") WHERE i."upSince" IS NOT NULL
  UNION ALL SELECT 'page ' || c."changeId", c."foundAt", 'PAGE', s."name", s."hostId", jsonb_build_object('changeId', c."changeId", 'watchName', w."name", 'summary', c."summary", 'addedWords', c."addedWords", 'removedWords', c."removedWords") FROM "page_change" c JOIN "watch" w USING ("watchId") JOIN "site" s USING ("siteId")`;

type Part = { kinds?: TimelineKind[]; hostId?: string | null; from?: Date; before?: { at: Date; id: string }; limit: number };
const read = (manager: EntityManager, { kinds, hostId, from, before, limit }: Part): Promise<Found[]> => manager.query(
  `SELECT * FROM (${ALL}) AS found WHERE ($1::text[] IS NULL OR kind = ANY($1)) AND ($2::uuid IS NULL OR "hostId" = $2) AND ($3::timestamptz IS NULL OR at >= $3) AND ($4::timestamptz IS NULL OR (at, id) < ($4, $5)) ORDER BY at DESC, id DESC LIMIT $6`,
  [kinds ?? null, hostId ?? null, from ?? null, before?.at ?? null, before?.id ?? '', limit]);

export default class TimelineService {
  /** The newest first. `before` is where the next page begins. */
  static async list({ groups, hostId, before, limit }: ListTimelineInput): Promise<{ items: TimelineRow[]; before: string | null }> {
    const [, at, id] = /^(\S+) (.+)$/.exec(before ?? '') ?? [];
    const found = await read((await systemDataSource()).manager, { kinds: groups.length > 0 ? groups.flatMap((name) => GROUPS[name]!.kinds) : undefined, hostId, before: at ? { at: new Date(at), id: id! } : undefined, limit: limit + 1 });
    const items = found.slice(0, limit).map(rowOf);
    const last = items.at(-1);
    return { items, before: found.length > limit && last ? `${last.at} ${last.id}` : null };
  }

  /** What happened in the minutes before a failure. `isNear`: on the same server, or in the project that was being deployed. */
  static async around(manager: EntityManager, { incidentId, openedAt, watchIds, project }: { incidentId: string; openedAt: Date; watchIds: string[]; project: string | null }): Promise<AroundRow[]> {
    const found = (await read(manager, { from: new Date(openedAt.getTime() - BEFORE_MS), before: { at: new Date(openedAt.getTime() + AFTER_MS), id: '' }, limit: MOST_AROUND })).filter(({ data }) => data.incidentId !== incidentId);
    if (found.length === 0) return [];
    const [hosts, watches] = [await manager.find(Host, { select: { hostId: true, address: true, about: true } as never }), await manager.find(Watch, { where: { watchId: In(watchIds) }, relations: { site: true } })];
    const near = new Set(watches.map((watch) => hostOf(watch, watch.site, hosts)));
    return found.map((one) => ({ ...rowOf(one), isNear: (one.hostId !== null && near.has(one.hostId)) || (one.kind === 'DEPLOYMENT' && one.place === project) }));
  }
}
