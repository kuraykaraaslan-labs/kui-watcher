import 'server-only';
import { systemDataSource } from '@/libs/typeorm';
import HostStateService from '@/modules/host/host.state.service';
import { STATES } from '@/modules/host/host.topics';
import type { SearchRow } from './search.types';

const MOST = 20;
type Found = { id: string; title: string; text: string | null; at?: Date | null; topic?: string };
type Place = { group: string; sql: string; href: (id: string) => string; isNoted?: true };

/** $1: what is looked for, as a pattern. Each asks for few, so that one place does not hide the others. */
const PLACES: Place[] = [
  { group: 'Servers', href: (id) => `/servers/${id}`, sql: `SELECT "hostId" AS id, "name" AS title, concat_ws(', ', "about"->>'os', "address", (SELECT string_agg(a, ', ') FROM jsonb_array_elements_text("about"->'addresses') a)) AS text FROM "host" WHERE concat_ws(' ', "name", "address", "about"->>'hostname', "about"->>'os', "about"->>'addresses', "steps", "notes") ILIKE $1 ORDER BY "name"` },
  { group: 'Sites', href: (id) => `/watches/${id}`, sql: `SELECT w."watchId" AS id, s."name" || ': ' || w."name" AS title, concat_ws(', ', split_part(w."url", '?', 1), w."serverAddress") AS text FROM "watch" w JOIN "site" s USING ("siteId") WHERE w."watchKind" <> 'HOST' AND concat_ws(' ', s."name", array_to_string(s."tags", ' '), s."steps", s."notes", w."name", w."url", w."serverAddress") ILIKE $1 ORDER BY s."name", w."name"` },
  { group: 'Services', href: (id) => `/servers/${id}`, sql: `SELECT h."hostId" AS id, h."name" AS title, item->>'kind' || ' ' || (item->>'name') AS text FROM "host" h, jsonb_array_elements(coalesce(h."latest"->'items', '[]')) item WHERE item->>'kind' || ' ' || (item->>'name') ILIKE $1 ORDER BY 2, 3` },
  { group: 'Ports, rules, accounts and files', isNoted: true, href: (id) => `/servers/${id}`, sql: `SELECT h."hostId" AS id, h."name" AS title, concat_ws(': ', line.key, nullif(line.value, '')) AS text, t."topic" FROM "host_state" t JOIN "host" h USING ("hostId"), jsonb_each_text(t."lines") line WHERE concat_ws(' ', line.key, line.value) ILIKE $1 ORDER BY 2, t."topic" <> 'LISTENING', t."topic", 3` },
  { group: 'Incidents', href: (id) => `/incidents/${id}`, sql: `SELECT i."incidentId" AS id, w."siteName" || ': ' || w."watchName" AS title, w."detail" AS text, w."downSince" AS at FROM "incident_watch" w JOIN "incident" i USING ("incidentId") WHERE concat_ws(' ', w."siteName", w."watchName", w."url", w."detail", i."note") ILIKE $1 ORDER BY w."downSince" DESC` },
  { group: 'Logins and restarts', isNoted: true, href: (id) => `/servers/${id}`, sql: `SELECT e."hostId" AS id, h."name" AS title, e."text", e."at" FROM "event" e JOIN "host" h USING ("hostId") WHERE concat_ws(' ', e."text", h."name") ILIKE $1 ORDER BY e."at" DESC` },
  { group: 'Deployments', href: () => '/timeline?groups=deployments', sql: `SELECT "deploymentId" AS id, "project" || ' ' || "number" AS title, concat_ws(', ', "commit", "message") AS text, "startedAt" AS at FROM "deployment" WHERE concat_ws(' ', "project", "commit", "message") ILIKE $1 ORDER BY "startedAt" DESC` },
  { group: 'Contracts', href: () => '/contracts', sql: `SELECT "contractId" AS id, "name" AS title, "provider" AS text FROM "contract" WHERE concat_ws(' ', "name", "provider", "note") ILIKE $1 ORDER BY "name"` },
];

export default class SearchService {
  static async find(words: string, userId: string): Promise<SearchRow[]> {
    const source = await systemDataSource();
    const pattern = `%${words.replace(/[\\%_]/g, '\\$&')}%`;
    const rows: SearchRow[] = [];
    for (const { group, sql, href } of PLACES) {
      const found: Found[] = await source.query(`${sql} LIMIT ${MOST}`, [pattern]);
      rows.push(...found.map(({ id, title, text, at, topic }, index) => ({ id: `${group} ${index}`, group, title, text: `${topic ? `${STATES[topic]?.name ?? topic}: ` : ''}${text ?? ''}`, href: href(id), at: at?.toISOString() ?? null })));
    }
    await HostStateService.noteSeen(rows.filter(({ group }) => PLACES.find((place) => place.group === group)!.isNoted).map(({ title }) => title), userId);
    return rows;
  }
}
