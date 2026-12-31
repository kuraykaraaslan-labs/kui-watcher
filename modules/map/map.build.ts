import type { DeployerAnswer } from '@/modules/deployer/deployer.types';
import { serviceTopic, titleOfTopic, topicOf } from '@/modules/host/host.topics';
import type { HostReportInput } from '@/modules/host/host.types';
import { hostAt, type Placed } from '@/modules/host/host.where';
import type { FactSettings } from '@/modules/fact/fact.types';
import type { Health } from '@/modules/host/host.types';
import type { MapPart, MapSite, MapView, PartGroup, Standing } from './map.types';

const GROUP_OF: Record<string, PartGroup> = { nginx: 'web', caddy: 'web', container: 'containers', postgresql: 'databases', mysql: 'databases', redis: 'databases', backup: 'backups', docker: 'services', mail: 'services', wireguard: 'services', openvpn: 'services' };
/** A server names its services itself, so also "constructor". */
const groupOf = (kind: string): PartGroup | undefined => (Object.hasOwn(GROUP_OF, kind) ? GROUP_OF[kind] : undefined);
/** The worst first. */
const ORDER = ['DOWN', 'ONE_PLACE', 'SUSPECT', 'SLOW', 'NEW', 'UP'];

export type KnownHost = Placed & { name: string; seenAt: Date | null; latest: HostReportInput | null };
export type KnownWatch = Standing & { watchId: string; siteId: string; name: string; host: string; hostId: string | null; serverAddress: string | null; dependsOnId: string | null; endsAt: Date | null; health: Health | null; fact: FactSettings | null };
export type KnownSite = { siteId: string; name: string; hostId: string | null };

const standingOf = ({ watchKind, watchState, isPaused, isMeasured, lastReason }: Standing): Standing => ({ watchKind, watchState, isPaused, isMeasured, lastReason });
export const worstOf = <T extends Standing>(watches: T[]): T | null => [...watches].sort((a, b) => Number(a.isPaused) - Number(b.isPaused) || ORDER.indexOf(a.watchState) - ORDER.indexOf(b.watchState))[0] ?? null;
const byName = <T extends { name: string }>(rows: T[]): T[] => rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

function partsOf({ latest }: KnownHost, watches: KnownWatch[]): Record<PartGroup, MapPart[]> {
  const parts: Record<PartGroup, MapPart[]> = { web: [], containers: [], databases: [], backups: [], services: [] };
  const watched = new Map(watches.map((watch) => [watch.health!.topic, watch]));
  const put = (group: PartGroup, topic: string, title: string, problem: string | null): void => { const watch = watched.get(topic); parts[group].push({ name: title, watchId: watch?.watchId ?? null, standing: watch ? standingOf(watch) : null, problem }); };
  const items = latest?.items ?? [];
  for (const item of items) if (groupOf(item.kind)) put(groupOf(item.kind)!, serviceTopic(item), item.kind === 'container' || item.kind === 'backup' ? item.name : titleOfTopic(serviceTopic(item)), item.problem);
  const present = new Set(items.map(serviceTopic));
  // What is watched and gone still belongs there.
  for (const topic of watched.keys()) {
    const known = topicOf(topic);
    if (known?.kind === 'UNIT') put('services', topic, known.name, null);
    else if (known?.kind === 'SERVICE' && groupOf(known.service) && !present.has(topic)) put(groupOf(known.service)!, topic, titleOfTopic(topic), null);
  }
  for (const group of Object.values(parts)) byName(group);
  return parts;
}

/** Out of what the agents, the checks and kui-deployer say; only what they cannot know was entered by hand. */
export function buildMap(hosts: KnownHost[], sites: KnownSite[], watches: KnownWatch[], answers: DeployerAnswer[]): MapView {
  const siteNames = new Map(sites.map(({ siteId, name }) => [siteId, name]));
  const byId = new Map(watches.map((watch) => [watch.watchId, watch]));
  const projects = new Map(answers.flatMap(({ domains }) => domains.map(({ name, project }) => [name, project] as const)));
  const placed: { site: MapSite; hostId: string | null }[] = sites.flatMap((site) => {
    const own = watches.filter(({ siteId, watchKind }) => siteId === site.siteId && watchKind !== 'HOST');
    const worst = worstOf(own);
    if (!worst) return [];
    const [found] = own.flatMap(({ serverAddress }) => hostAt(serverAddress, hosts) ?? []);
    const names = [...new Set(own.filter(({ watchKind }) => ['HTTP', 'CERTIFICATE', 'DOMAIN'].includes(watchKind)).map(({ host }) => host))].map((host) => {
      const endOf = (isDomain: boolean): string | null => own.filter((watch) => watch.host === host && (watch.watchKind === 'DOMAIN') === isDomain).flatMap(({ endsAt }) => endsAt ?? []).sort((a, b) => a.getTime() - b.getTime())[0]?.toISOString() ?? null;
      return { host, certificateEndsAt: endOf(false), registrationEndsAt: endOf(true) };
    });
    const parents = own.flatMap(({ dependsOnId }) => byId.get(dependsOnId ?? '') ?? []).filter(({ siteId }) => siteId !== site.siteId);
    return [{
      hostId: site.hostId ?? found ?? null,
      site: {
        siteId: site.siteId, name: site.name, watchId: worst.watchId, standing: standingOf(worst), placedBy: site.hostId ? 'HAND' as const : found ? 'ADDRESS' as const : null,
        address: own.find(({ serverAddress }) => serverAddress)?.serverAddress ?? null, project: own.flatMap(({ host }) => projects.get(host) ?? [])[0] ?? null, names,
        dependsOn: [...new Set(parents.map(({ siteId, name }) => `${siteNames.get(siteId)}: ${name}`))],
      },
    }];
  });
  return {
    hosts: byName(hosts.map((host) => {
      const own = watches.filter(({ hostId }) => hostId === host.hostId);
      const worst = worstOf(own);
      return {
        hostId: host.hostId, name: host.name, system: host.about?.os ?? null, seenAt: host.seenAt?.toISOString() ?? null, watchId: worst?.watchId ?? null, standing: worst && standingOf(worst),
        parts: partsOf(host, own), sites: byName(placed.filter(({ hostId }) => hostId === host.hostId).map(({ site }) => site)),
      };
    })),
    // Those on one address stand together.
    elsewhere: placed.filter(({ hostId }) => hostId === null).map(({ site }) => site).sort((a, b) => (a.address ?? '~').localeCompare(b.address ?? '~') || a.name.localeCompare(b.name)),
  };
}
