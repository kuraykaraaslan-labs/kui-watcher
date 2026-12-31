import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { LessThan, type DataSource, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import { isPublicAddress } from '@/modules/fetcher/fetcher.guard';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import EventService from '@/modules/event/event.service';
import type { AuditAction } from '@/modules/audit_log/audit_log.types';
import IncidentService from '@/modules/incident/incident.service';
import { HTTP } from '@/modules/page/page.decide';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import WatchMessages from '@/modules/watch/watch.messages';
import WatchService from '@/modules/watch/watch.service';
import { Host } from './entities/Host';
import { HostReport } from './entities/HostReport';
import { HostState } from './entities/HostState';
import { HostSummary } from './entities/HostSummary';
import HostMessages from './host.messages';
import { keepLogins } from './host.logins';
import { hashOf } from './host.outside';
import { keepState } from './host.state.keeper';
import HostStateService from './host.state.service';
import { itemKey, rulesFor, serviceTopic, STATES, titleOfTopic, topicOf, topicsIn, unitTopic } from './host.topics';
import { MB, SILENT_SECONDS, type Course, type HostCourses, type HostDetails, type HostInput, type HostNotes, type HostReportInput, type HostRow, type HostTopic, type HostWatchInput, type Lines, type ReportsInput, type Window } from './host.types';

const DAY_MS = 86_400_000;
const KEEP_REPORTS_DAYS = 14;
const KEEP_HOURS_DAYS = 90;
/** An agent reports once a minute, and after 20 seconds if something changed. */
const EACH_MS = 10_000;
/** The agent keeps a day of reports; a little more, because the first ones wait for the last ones. */
const OLDEST_MS = 26 * 3_600_000;
const AHEAD_MS = 60_000;
/** A clock that is wrong by less than this is not corrected. */
const SKEW_MS = 10_000;
/** The time since the start is counted anew with each report, so it moves a little by itself. */
const RESTARTED_MS = 60_000;
/** After a silence, what the server kept meanwhile gets this long to arrive before the end is told. */
const SETTLE_MS = 5_000;
/** Values of the server itself; those of services have a space in their name and are kept only if the service is watched. */
const OWN_VALUE = /^([A-Za-z]+$|disk:|inode:|again:)/;
const WINDOWS: Record<Window, { step: string; days: number }> = { day: { step: '5 minutes', days: 1 }, week: { step: '1 hour', days: 7 }, year: { step: '1 day', days: 365 } };

/** What an item says besides its values. */
const INFO: Record<string, string> = { databases: 'Largest databases', connected: 'Connected', addresses: 'May use', ports: 'Tried ports, in the last ten minutes', countries: 'From', type: 'Kind' };

const fullestOf = (values: Record<string, number>): number => Math.max(...Object.entries(values).flatMap(([key, value]) => (key.startsWith('disk:') ? [value] : [])), -1);

/** All values of a report by one name each. */
function valuesOf({ values, items, units }: HostReportInput, topics: string[]): Record<string, number> {
  const kept = Object.entries(values).filter(([key]) => OWN_VALUE.test(key) || topics.some((topic) => (key.startsWith('memory:') ? topic === unitTopic(key.slice('memory:'.length)) : `service ${key}`.startsWith(`${topic}/`))));
  const ofServices = (items ?? []).filter((item) => topics.includes(serviceTopic(item))).flatMap((item) => Object.entries(item.values).map(([key, value]) => [itemKey(item, key), value] as const));
  const ofUnits = Object.entries(units).flatMap(([name, [, count, memory]]) => [...(count > 0 ? [[`again:${name}`, count] as const] : []), ...(memory && topics.includes(unitTopic(name)) ? [[`memory:${name}`, memory * MB] as const] : [])]);
  return Object.fromEntries([...kept, ...ofServices, ...ofUnits]);
}

export default class HostService {
  static async list(): Promise<HostRow[]> {
    const manager = (await systemDataSource()).manager;
    const [hosts, watches] = [await manager.find(Host, { order: { name: 'ASC' } }), await manager.find(Watch, { where: { watchKind: 'HOST' }, order: { createdAt: 'ASC', name: 'ASC' } })];
    return hosts.map((host) => this.rowOf(host, watches.filter(({ hostId }) => hostId === host.hostId)));
  }

  static async get(hostId: string): Promise<HostDetails> {
    const { host, manager } = await this.find(hostId);
    const watches = await manager.find(Watch, { where: { hostId }, order: { createdAt: 'ASC', name: 'ASC' } });
    const { latest, about, agent } = host;
    const states = await manager.findBy(HostState, { hostId });
    const watched = new Set(watches.map(({ health }) => health!.topic));
    const items = latest?.items ?? [];
    const offers = !latest ? [] : [
      ...[...topicsIn(latest), ...states.flatMap(({ topic }) => (STATES[topic]?.isTried ? [] : [topic]))].map((topic) => ({ topic, title: titleOfTopic(topic), problem: null, needsLogin: false })),
      ...items.filter((item) => topicOf(serviceTopic(item)) !== null).map((item) => ({ topic: serviceTopic(item), title: titleOfTopic(serviceTopic(item)), problem: item.problem, needsLogin: item.info.needs === 'login' })),
    ].filter(({ topic }) => !watched.has(topic));
    const needing = new Set(items.filter(({ info }) => info.needs === 'login').map(({ kind }) => kind));
    const hints = [
      ...(latest && !latest.hasRoot ? [{ title: 'The part of the agent that reads WireGuard, OpenVPN, containers and the health of the disks does not run', command: 'systemctl status kui-watcher-agent-root.timer' }] : []),
      ...(needing.has('postgresql') ? [{ title: 'PostgreSQL answers, but does not let the agent see how it is. This user may only read the state', command: `sudo -u postgres psql -c 'CREATE ROLE "kui-watcher-agent" LOGIN IN ROLE pg_monitor'` }] : []),
      ...(needing.has('redis') ? [{ title: 'Redis wants a password. Enter it as "redis": {"password": "…"} in', command: '/etc/kui-watcher-agent/config.json' }] : []),
      ...(needing.has('mysql') ? [{ title: 'MySQL needs a user that may only read the state. Put its name and password into a file, and enter it as "mysql": {"defaultsFile": "…"} in', command: '/etc/kui-watcher-agent/config.json' }] : []),
    ];
    return {
      ...this.rowOf(host, watches), steps: host.steps, notes: host.notes, about, agent, hasRoot: latest?.hasRoot ?? false, unread: latest?.unread ?? [], busiest: latest?.busiest ?? { memory: [], cpu: [] }, offers, hints,
      outside: { offered: [...new Set([host.address ?? '', ...(about?.addresses ?? [])])].filter(isPublicAddress), chosen: watches.find(({ health }) => health!.topic === 'OUTSIDE')?.health?.addresses ?? [] },
      units: Object.keys(latest?.units ?? {}).filter((name) => !watched.has(unitTopic(name))).sort(),
    };
  }

  /** Tries the ports of these addresses from now on. */
  static async lookFromOutside(hostId: string, addresses: string[], userId: string, now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await manager.findOne(Host, { where: { hostId }, lock: { mode: 'pessimistic_write' } });
      if (!host) throw new AppError(HostMessages.NOT_FOUND, 404);
      HostStateService.refuseForeign(host, addresses);
      const known = (await manager.findBy(Watch, { hostId })).find(({ health }) => health!.topic === 'OUTSIDE');
      // Another address has other ports, so all of it begins again.
      await manager.upsert(HostState, { hostId, topic: 'OUTSIDE', scan: null, seenAt: null, hash: '' }, ['hostId', 'topic']);
      if (known) await manager.update(Watch, { watchId: known.watchId }, { health: { ...known.health!, addresses } });
      else await this.watch(manager, host, await this.siteOf(manager, host), ['OUTSIDE'], now, addresses);
      await WatchService.record(manager, userId, known ? 'WATCH_CHANGED' : 'WATCH_ADDED', titleOfTopic('OUTSIDE'), host.name);
    });
  }

  /** What was found without the agent, such as the rules of the provider. It is watched from then on. */
  static async keepFound(hostId: string, topic: string, lines: Lines, now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await manager.findOne(Host, { where: { hostId }, lock: { mode: 'pessimistic_write' } });
      if (!host) return;
      await keepState(manager, hostId, topic, { hash: hashOf(lines), lines }, now);
      if (!host.topics.includes(topic)) {
        await this.watch(manager, host, await this.siteOf(manager, host), [topic], now);
        await manager.update(Host, { hostId }, { topics: [...host.topics, topic] });
      }
      await manager.query(`UPDATE "watch" SET "nextCheckAt" = $3 WHERE "hostId" = $1 AND "health"->>'topic' = $2 AND NOT "isPaused" AND "leaseId" IS NULL`, [hostId, topic, now]);
    });
  }

  /** The token is given back once and never again. */
  static async add({ name, tags }: HostInput, userId: string, now = new Date()): Promise<{ hostId: string; token: string }> {
    const [hostId, token] = [randomUUID(), randomToken()];
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(Host, { hostId, name, tokenHash: hashToken(token), topics: ['REPORTS'] });
      await this.watch(manager, { hostId, name }, await WatchService.siteFor(manager, name, tags), ['REPORTS'], now);
      await AuditLogService.record({ userId, action: 'HOST_ADDED', target: name }, manager);
    }).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(HostMessages.EXISTS, 409) : error; });
    return { hostId, token };
  }

  static async describe(hostId: string, { steps, notes }: HostNotes, userId: string): Promise<void> {
    await this.edit(hostId, userId, 'HOST_CHANGED', (manager) => manager.update(Host, { hostId }, { steps, notes }));
  }

  static async renew(hostId: string, userId: string): Promise<{ token: string }> {
    const token = randomToken();
    await this.edit(hostId, userId, 'HOST_TOKEN_CHANGED', (manager) => manager.update(Host, { hostId }, { tokenHash: hashToken(token) }));
    return { token };
  }

  /** With its watches and curves. Its site goes too, unless something else is watched there. */
  static async remove(hostId: string, userId: string, now = new Date()): Promise<void> {
    await this.edit(hostId, userId, 'HOST_REMOVED', async (manager) => {
      const watches = await manager.findBy(Watch, { hostId });
      for (const { watchId } of watches) await IncidentService.letGo(manager, watchId, now);
      await manager.delete(Host, { hostId });
      for (const siteId of new Set(watches.map((watch) => watch.siteId))) if (!await manager.existsBy(Watch, { siteId })) await manager.delete(Site, { siteId });
    });
  }

  /** What the owner chose of what was found. */
  static async choose(hostId: string, topics: string[], userId: string, now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await manager.findOne(Host, { where: { hostId }, lock: { mode: 'pessimistic_write' } });
      if (!host) throw new AppError(HostMessages.NOT_FOUND, 404);
      const { latest, name } = host;
      const states = await manager.findBy(HostState, { hostId });
      const known = new Set(latest ? [...states.flatMap(({ topic }) => (STATES[topic]?.isTried ? [] : [topic])), ...topicsIn(latest), ...(latest.items ?? []).map(serviceTopic), ...Object.keys(latest.units).map(unitTopic)] : []);
      if (topics.some((topic) => !known.has(topic) || !topicOf(topic))) throw new AppError(HostMessages.UNKNOWN_TOPIC, 409);
      const watched = new Set((await manager.findBy(Watch, { hostId })).map(({ health }) => health!.topic));
      const fresh = [...new Set(topics)].filter((topic) => !watched.has(topic));
      await this.watch(manager, host, await this.siteOf(manager, host), fresh, now);
      await manager.update(Host, { hostId }, { topics: [...new Set([...host.topics, ...fresh])] });
      for (const topic of fresh) await WatchService.record(manager, userId, 'WATCH_ADDED', titleOfTopic(topic), name);
    });
  }

  static async change(watchId: string, { name, limits, ignored, dependsOnId, channelIds }: HostWatchInput, userId: string, now = new Date()): Promise<void> {
    await WatchService.edit(watchId, async (watch, manager) => {
      if (!watch.health) throw new AppError(WatchMessages.WRONG_KIND, 409);
      await WatchService.refuseRing(manager, watchId, dependsOnId);
      await manager.update(Watch, { watchId }, { name, health: { ...watch.health, limits, ignored }, dependsOnId, channelIds, ...(watch.isPaused ? {} : { nextCheckAt: now }), leaseId: null, leaseUntil: null });
      await WatchService.record(manager, userId, 'WATCH_CHANGED', name, watch.url);
    });
  }

  /** Who reports? Only by its token; it says nothing about which server, so that nobody can write for another one. */
  static async byRequest(request: NextRequest): Promise<Host> {
    const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
    const host = token && await (await systemRepository(Host)).findOneBy({ tokenHash: hashToken(token) });
    if (!host) throw new AppError(HostMessages.WRONG_TOKEN, 401);
    return host;
  }

  static async nameOf(hostId: string): Promise<string> {
    return (await this.find(hostId)).host.name;
  }

  static async receive(hostId: string, { agent, now: theirNow, reports }: ReportsInput, address: string | null, now = new Date()): Promise<void> {
    const skew = now.getTime() - Date.parse(theirNow);
    const shift = Math.abs(skew) > SKEW_MS ? skew : 0;
    const timely = reports.map((report) => ({ ...report, at: new Date(Date.parse(report.at) + shift) })).filter(({ at }) => at.getTime() > now.getTime() - OLDEST_MS && at.getTime() < now.getTime() + AHEAD_MS);
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await manager.findOne(Host, { where: { hostId }, lock: { mode: 'pessimistic_write' } });
      if (!host) return;
      const watched = (await manager.findBy(Watch, { hostId })).map(({ health }) => health!.topic);
      const newest = timely.filter(({ items }) => items).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
      const isNew = newest !== undefined && (!host.latest || newest.at.toISOString() > host.latest.at);
      const latest = isNew ? { ...newest, at: newest.at.toISOString(), states: {}, events: null } : null;
      if (latest) {
        // What every server has is watched without being asked for.
        const states = Object.entries(newest!.states).filter(([topic]) => Object.hasOwn(STATES, topic) && !STATES[topic]!.isTried && topic !== 'LOGINS');
        for (const [topic, state] of states) await keepState(manager, hostId, topic, state, now);
        const { events } = newest!;
        if (events) await keepLogins(manager, hostId, events.map((event) => ({ ...event, at: new Date(Math.min(now.getTime(), Date.parse(event.at) + shift)).toISOString() })), now);
        const fresh = [...topicsIn(latest), ...states.map(([topic]) => topic), ...(events ? ['LOGINS'] : [])].filter((topic) => !host.topics.includes(topic));
        if (fresh.length > 0) await this.watch(manager, host, await this.siteOf(manager, host), fresh, now);
        const upSince = latest.upSince ? new Date(Math.min(now.getTime(), Date.parse(latest.upSince) + shift)) : null;
        if (upSince && host.upSince && upSince.getTime() - host.upSince.getTime() > RESTARTED_MS) await EventService.note(manager, [{ hostId, eventKey: `up ${upSince.toISOString()}`, at: upSince, kind: 'RESTART', text: 'The server started', isNew: false }]);
        await manager.update(Host, { hostId }, { seenAt: now, agent, address, upSince, latest, about: latest.about ?? host.about, topics: [...host.topics, ...fresh] } as never);
      } else await manager.update(Host, { hostId }, { seenAt: now });
      for (const report of timely) {
        // A server that reports more often than it should has only so many rows.
        report.at.setTime(Math.floor(report.at.getTime() / EACH_MS) * EACH_MS);
        await manager.createQueryBuilder().insert().into(HostReport).values({ hostId, at: report.at, values: valuesOf({ ...report, at: report.at.toISOString() }, watched) }).orIgnore().execute();
      }
      if (!latest) return;
      const wasSilent = host.seenAt !== null && now.getTime() - host.seenAt.getTime() > SILENT_SECONDS * 1000;
      await manager.query(`UPDATE "watch" SET "nextCheckAt" = CASE WHEN "health"->>'topic' = 'REPORTS' THEN $2::timestamptz ELSE $3::timestamptz END WHERE "hostId" = $1 AND NOT "isPaused"`, [hostId, new Date(now.getTime() + (wasSilent ? SETTLE_MS : 0)), now]);
    });
  }

  static async courses(hostId: string, topic: string, window: Window, now = new Date()): Promise<HostCourses> {
    const { host: { latest }, manager } = await this.find(hostId);
    const watch = (await manager.findBy(Watch, { hostId })).find(({ health }) => health!.topic === topic);
    const rules = latest ? rulesFor(topic, latest, watch?.health?.limits ?? null) : [];
    const { step, days } = WINDOWS[window];
    const from = new Date(now.getTime() - days * DAY_MS);
    const [source, value, more] = window === 'day' ? ['host_report', `("values"->>k)::float8`, ''] : ['host_summary', `("values"->k->>1)::float8`, `AND "unit" = '${window === 'week' ? 'HOUR' : 'DAY'}'`];
    const time = window === 'day' ? '"at"' : '"startsAt"';
    // A step without a report is a gap in the line, not a straight line over it.
    const rows: { key: string; at: Date; value: number | null }[] = rules.length === 0 ? [] : await manager.query(
      `WITH known AS (SELECT k AS key, date_bin($4::interval, ${time}, 'epoch') AS at, avg(${value}) AS value FROM "${source}", unnest($2::text[]) AS k WHERE "hostId" = $1 AND ${time} >= $3 ${more} AND "values" ? k GROUP BY 1, 2),
         ends AS (SELECT key, min(at) AS first, max(at) AS last FROM known GROUP BY 1)
       SELECT e.key, t.at, known.value FROM ends e CROSS JOIN LATERAL generate_series(e.first, e.last, $4::interval) AS t(at) LEFT JOIN known ON known.key = e.key AND known.at = t.at ORDER BY t.at`, [hostId, rules.map(({ key }) => key), from, step]);
    const courses: Course[] = rules.map(({ key, short, label, unit, warn, bad }) => ({ key, short, label, unit, warn: warn ?? null, bad: bad ?? null, points: rows.filter((row) => row.key === key).map(({ at, value: seen }) => ({ at: at.toISOString(), value: seen })) }));
    const incidents: { since: Date; until: Date | null }[] = watch ? await manager.query(`SELECT "downSince" AS since, "upSince" AS until FROM "incident_watch" WHERE "watchId" = $1 AND ("upSince" IS NULL OR "upSince" > $2) ORDER BY "downSince" DESC LIMIT 50`, [watch.watchId, from]) : [];
    const topicItem = latest?.items?.find((item) => serviceTopic(item) === topic);
    const info = Object.fromEntries(Object.entries(topicItem?.info ?? {}).flatMap(([key, text]) => (INFO[key] && text ? [[INFO[key], text]] : [])));
    if (topic === 'HOLES' && latest) for (const [title, names] of [['Programs with holes that can be reached', latest.holes], ['Old packages', latest.old]] as const) if (names.length > 0) info[title] = names.join('; ');
    return { courses, info, incidents: incidents.map(({ since, until }) => ({ since: since.toISOString(), until: until?.toISOString() ?? null })) };
  }

  /** Hours and days out of the minutes. What a server kept during an outage comes up to a day late, so that much is made again. */
  static async summarize(now = new Date()): Promise<void> {
    const source = await systemDataSource();
    // Old ones go first, whatever happens to the rest.
    await (await systemRepository(HostReport)).delete({ at: LessThan(new Date(now.getTime() - KEEP_REPORTS_DAYS * DAY_MS)) });
    await (await systemRepository(HostSummary)).delete({ unit: 'HOUR', startsAt: LessThan(new Date(now.getTime() - KEEP_HOURS_DAYS * DAY_MS)) });
    for (const { hostId, name } of await (await systemRepository(Host)).find({ select: { hostId: true, name: true } })) {
      // Each server by itself, so that the values of one cannot stop the others.
      await this.summarizeOne(source, hostId, now).catch((error: unknown) => logger.error(`The values of ${name} could not be put together`, error));
    }
  }

  private static async summarizeOne(source: DataSource, hostId: string, now: Date): Promise<void> {
    for (const [unit, back] of [['HOUR', OLDEST_MS + 3_600_000], ['DAY', OLDEST_MS + DAY_MS]] as const) {
      const [row]: { last: Date | null }[] = await source.query('SELECT max("startsAt") AS last FROM "host_summary" WHERE "hostId" = $1 AND "unit" = $2', [hostId, unit]);
      const from = new Date(Math.min(row?.last?.getTime() ?? 0, now.getTime() - back));
      await source.query(
        `INSERT INTO "host_summary" ("hostId", "unit", "startsAt", "values")
         SELECT $3::uuid, $1, begin, jsonb_object_agg(key, jsonb_build_array(low, middle, high)) FROM (
           SELECT date_trunc('${unit}', "at", 'UTC') AS begin, key, min(value::float8) AS low, round(avg(value::float8)::numeric, 3) AS middle, max(value::float8) AS high
           FROM "host_report", jsonb_each_text("values") WHERE "hostId" = $3 AND "at" >= date_trunc('${unit}', $2::timestamptz, 'UTC') AND key NOT LIKE 'again:%' GROUP BY 1, 2) AS found
         GROUP BY begin ON CONFLICT ("hostId", "unit", "startsAt") DO UPDATE SET "values" = excluded."values"`, [unit, from, hostId]);
    }
  }

  private static rowOf({ hostId, name, seenAt, upSince, latest }: Host, watches: Watch[]): HostRow {
    const values = latest?.values ?? {};
    const disk = fullestOf(values);
    return {
      hostId, name, siteId: watches[0]?.siteId ?? null, seenAt: seenAt?.toISOString() ?? null, upSince: upSince?.toISOString() ?? null, os: latest?.about?.os ?? null, cpu: values.cpu ?? null, mem: values.mem ?? null, disk: disk === -1 ? null : disk,
      topics: watches.map(({ watchId, health, name: watchName, watchState, isPaused, isMeasured, lastReason, lastDetail }): HostTopic => ({ watchId, topic: health!.topic, name: watchName, watchKind: 'HOST', watchState, isPaused, isMeasured, lastReason, lastDetail })),
    };
  }

  private static async watch(manager: EntityManager, { hostId, name }: Pick<Host, 'hostId' | 'name'>, siteId: string, topics: string[], now: Date, addresses: string[] = []): Promise<void> {
    for (const topic of topics) {
      const watchId = randomUUID();
      // Each one by itself at its "host", so that all of a server are judged at once.
      await manager.insert(Watch, {
        watchId, siteId, name: titleOfTopic(topic).slice(0, 100), watchKind: 'HOST', url: `Server ${name}`, host: watchId, settings: HTTP, health: { hostId, topic, limits: {}, ignored: [], addresses }, hostId,
        intervalSeconds: 60, schedule: null, timeZone: null, nextCheckAt: now, plannedAt: now, stateSince: now,
      });
    }
  }

  private static async siteOf(manager: EntityManager, { hostId, name }: Host): Promise<string> {
    return (await manager.findOneBy(Watch, { hostId }))?.siteId ?? WatchService.siteFor(manager, name);
  }

  private static async find(hostId: string): Promise<{ host: Host; manager: EntityManager }> {
    const manager = (await systemDataSource()).manager;
    const host = await manager.findOneBy(Host, { hostId });
    if (!host) throw new AppError(HostMessages.NOT_FOUND, 404);
    return { host, manager };
  }

  private static async edit(hostId: string, userId: string, action: AuditAction, work: (manager: EntityManager) => Promise<unknown>): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await manager.findOneBy(Host, { hostId });
      if (!host) throw new AppError(HostMessages.NOT_FOUND, 404);
      await work(manager);
      await AuditLogService.record({ userId, action, target: host.name }, manager);
    });
  }
}
