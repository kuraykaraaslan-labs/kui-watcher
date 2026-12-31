import 'server-only';
import { Between, IsNull, MoreThanOrEqual, Not, type EntityManager } from 'typeorm';
import { systemDataSource } from '@/libs/typeorm';
import { CloudAccount } from '@/modules/cloud/entities/CloudAccount';
import { endingOf } from '@/modules/contract/contract.dates';
import ContractService from '@/modules/contract/contract.service';
import DeployerService from '@/modules/deployer/deployer.service';
import { Deployed } from '@/modules/deployer/entities/Deployed';
import { Deployer } from '@/modules/deployer/entities/Deployer';
import { Event } from '@/modules/event/entities/Event';
import { Host } from '@/modules/host/entities/Host';
import { STATES } from '@/modules/host/host.topics';
import { Incident } from '@/modules/incident/entities/Incident';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';
import { duration } from '@/modules/incident/incident.messages';
import MapService from '@/modules/map/map.service';
import { PageChange } from '@/modules/page/entities/PageChange';
import { Watch } from '@/modules/watch/entities/Watch';
import { REASONS } from '@/modules/watch/watch.messages';
import type { Overview, Point, Wall } from './overview.types';

const DAY_MS = 86_400_000;
/** `tags`: of the sites it is about. Without them it is only for who hears of everything. */
type Found = Omit<Point, 'isNew'> & { tags?: string[] };
export type TaggedPoint = Point & { tags?: string[] };
export function untagged({ key, title, detail, since, isNew, href }: TaggedPoint): Point { return { key, title, detail, since, isNew, href }; }
const MOST_LOGINS = 5;
const many = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
const some = (names: string[]): string => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

/** What is not down, but should be looked at before it is. What is down is an incident. */
async function attention(manager: EntityManager, now: Date): Promise<Found[]> {
  const watches = await manager.find(Watch, { where: { isPaused: false }, relations: { site: true }, order: { stateSince: 'DESC' } });
  const down = new Set((await manager.findBy(IncidentWatch, { upSince: IsNull() })).map(({ watchId }) => watchId));
  const isOdd = ({ watchId, watchState, isMeasured }: Watch): boolean => !down.has(watchId) && (['SLOW', 'ONE_PLACE', 'DOWN'].includes(watchState) || (!isMeasured && watchState !== 'NEW'));
  const states = watches.filter(isOdd).map(({ watchId, name, site, lastReason, lastDetail, watchState, stateSince, isMeasured }): Found => ({
    key: `watch ${watchId}`, title: `${site.name}: ${name}`, since: isMeasured ? stateSince.toISOString() : null, href: `/watches/${watchId}`, tags: site.tags,
    detail: [lastReason ? REASONS[lastReason] : !isMeasured ? 'Not measured' : watchState === 'SLOW' ? 'Slow' : watchState === 'ONE_PLACE' ? 'Down from one place only' : 'Not well', lastDetail].filter(Boolean).join('. '),
  }));
  const ends = new Map(watches.filter(({ endsAt, warnedDays, watchId }) => endsAt && warnedDays !== null && !down.has(watchId)).map((watch) => {
    const [endsAt, isName] = [watch.endsAt!, watch.watchKind === 'DOMAIN'];
    const left = Math.floor((endsAt.getTime() - now.getTime()) / DAY_MS);
    return [`end ${isName} ${watch.host} ${endsAt.toISOString()}`, { key: `end ${watch.watchId}`, title: `${isName ? 'Registration' : 'Certificate'} of ${watch.host}`, detail: left < 0 ? 'Has ended' : `Ends in ${many(left, 'day')}`, since: new Date(endsAt.getTime() - watch.warnedDays! * DAY_MS).toISOString(), href: `/watches/${watch.watchId}`, tags: watch.site.tags } satisfies Found] as const;
  }));
  const contracts = (await ContractService.due(now)).map((row): Found => ({ key: `contract ${row.contractId}`, title: `${row.name}${row.provider && ` at ${row.provider}`}`, detail: `${endingOf(row)[0]!.toUpperCase()}${endingOf(row).slice(1)}${row.price ? `, ${row.currency} ${row.price}` : ''}`, since: new Date(Date.parse(row.endsAt!) - row.remindDays * DAY_MS).toISOString(), href: '/contracts' }));
  const unseen: { hostId: string; name: string; topics: string[]; since: Date }[] = await manager.query(
    `SELECT h."hostId", h."name", array_agg(a."topic" ORDER BY a."topic") AS topics, min(a."agreedAt") AS since FROM (SELECT DISTINCT ON ("hostId", "topic") "hostId", "topic", "agreedAt", "agreedBy" FROM "agreed_state" ORDER BY "hostId", "topic", "agreedAt" DESC) a JOIN "host" h USING ("hostId") WHERE a."agreedBy" IS NULL GROUP BY 1, 2 ORDER BY 2`);
  const servers = tagsOfServers(watches);
  const finds = unseen.map(({ hostId, name, topics, since }): Found => ({ key: `unseen ${hostId}`, title: name, detail: `Found like this, and nobody has looked through it: ${topics.map((topic) => STATES[topic]?.name ?? topic).join(', ')}`, since: since.toISOString(), href: `/servers/${hostId}`, tags: servers.get(hostId) }));
  const asked = [...(await manager.findBy(Deployer, { problem: Not(IsNull()) })).map((row) => ({ ...row, href: '/settings/deployers' })), ...(await manager.findBy(CloudAccount, { problem: Not(IsNull()) })).map((row) => ({ ...row, href: '/settings/clouds' }))]
    .map(({ name, problem, seenAt, createdAt, href }): Found => ({ key: `asked ${href} ${name}`, title: name, detail: `Does not answer as it should: ${problem}`, since: (seenAt ?? createdAt).toISOString(), href }));
  return [...states, ...ends.values(), ...contracts, ...finds, ...asked];
}

/** A server belongs to the sites that its own watches stand under. */
const tagsOfServers = (watches: Watch[]): Map<string, string[]> => new Map(watches.flatMap(({ hostId, site }) => (hostId ? [[hostId, site.tags] as const] : [])));

async function news(manager: EntityManager, from: Date, now: Date): Promise<Found[]> {
  const over = await manager.find(Incident, { where: { closedAt: Between(from, now) }, relations: { watches: true }, order: { closedAt: 'DESC' } });
  const logins = await manager.find(Event, { where: { isNew: true, at: MoreThanOrEqual(from) }, relations: { host: true }, order: { at: 'DESC' }, take: 2_000 });
  const watches = await manager.find(Watch, { relations: { site: true } });
  const [servers, tagsOf] = [tagsOfServers(watches), new Map(watches.map(({ watchId, site }) => [watchId, site.tags]))];
  // One server with many logins must not hide the others.
  const byHost = Map.groupBy(logins, ({ hostId }) => hostId);
  const failed = await manager.find(Deployed, { where: { status: 'FAILED', startedAt: MoreThanOrEqual(from) }, order: { startedAt: 'DESC' } });
  const unread = await manager.countBy(PageChange, { isRead: false });
  const offered = (await DeployerService.list()).flatMap((row) => row.offered.map(({ name }) => name));
  return [
    ...over.map(({ incidentId, openedAt, closedAt, watches }): Found => ({ key: `incident ${incidentId}`, title: some([...new Set(watches.map(({ siteName }) => siteName))]), detail: `Was not well for ${duration(openedAt, closedAt!)}, and is again`, since: closedAt!.toISOString(), href: `/incidents/${incidentId}`, tags: watches.flatMap(({ watchId }) => tagsOf.get(watchId ?? '') ?? []) })),
    ...[...byHost.values()].flatMap((events) => [
      ...events.slice(0, MOST_LOGINS).map(({ eventId, hostId, host, text, at }): Found => ({ key: `event ${eventId}`, title: host.name, detail: `Never seen before: ${text}`, since: at.toISOString(), href: `/servers/${hostId}`, tags: servers.get(hostId) })),
      ...(events.length > MOST_LOGINS ? [{ key: `events ${events[0]!.hostId}`, title: events[0]!.host.name, detail: `And ${events.length - MOST_LOGINS} more that were never seen before`, since: null, href: `/servers/${events[0]!.hostId}`, tags: servers.get(events[0]!.hostId) }] : []),
    ]),
    ...failed.map(({ deploymentId, project, number, startedAt }): Found => ({ key: `deployment ${deploymentId}`, title: project, detail: `Deployment ${number} failed`, since: startedAt.toISOString(), href: '/timeline' })),
    ...(unread > 0 ? [{ key: 'changes', title: 'Pages', detail: `${many(unread, 'change')} not read yet`, since: null, href: '/changes' }] : []),
    ...(offered.length > 0 ? [{ key: 'offered', title: offered.length === 1 ? 'A domain is not watched yet' : `${offered.length} domains are not watched yet`, detail: some(offered), since: null, href: '/settings/deployers' }] : []),
  ];
}

export default class OverviewService {
  static async get(now = new Date()): Promise<Overview> {
    const manager = (await systemDataSource()).manager;
    const plain = (points: TaggedPoint[]): Point[] => points.map(untagged);
    const found = await this.find(now);
    return { watches: await manager.countBy(Watch, { watchKind: Not('HOST') }), servers: await manager.count(Host), attention: plain(found.attention), news: plain(found.news) };
  }

  /** The same with the tags of the sites, for who hears only of some. */
  static async find(now: Date, from = new Date(now.getTime() - DAY_MS)): Promise<{ attention: TaggedPoint[]; news: TaggedPoint[] }> {
    const manager = (await systemDataSource()).manager;
    const marked = (found: Found[]): TaggedPoint[] => found.map((one) => ({ ...one, isNew: one.since !== null && Date.parse(one.since) >= from.getTime() }));
    return { attention: marked(await attention(manager, now)), news: marked(await news(manager, from, now)) };
  }

  /** For a screen that everybody sees: neither addresses nor reasons. */
  static async wall(now = new Date()): Promise<Wall> {
    const manager = (await systemDataSource()).manager;
    const { hosts, elsewhere } = await MapService.get();
    const open = await manager.find(Incident, { where: { closedAt: IsNull() }, relations: { watches: true }, order: { openedAt: 'ASC' } });
    const tile = (isServer: boolean) => ({ name, standing }: { name: string; standing: Wall['tiles'][number]['standing'] | null }) => (standing ? [{ name, isServer, standing }] : []);
    return {
      at: now.toISOString(), attention: (await attention(manager, now)).length,
      tiles: [...hosts.flatMap(tile(true)), ...[...hosts.flatMap(({ sites }) => sites), ...elsewhere].flatMap(tile(false)).sort((a, b) => a.name.localeCompare(b.name))],
      open: open.map(({ openedAt, watches }) => ({ names: [...new Set(watches.filter(({ upSince }) => !upSince).map(({ siteName }) => siteName))], since: openedAt.toISOString() })),
    };
  }
}
