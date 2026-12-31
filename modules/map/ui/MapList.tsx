'use client';

import { AlertBanner, Badge, Button, Card, ServiceMap, type ServiceEdge, type ServiceHealth, type ServiceNode } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { SiteDialog } from '@/modules/site/ui/SiteDialog';
import { shownState, WatchStateBadge } from '@/modules/watch/ui/WatchStateBadge';
import { PART_GROUPS, type MapHost, type MapPart, type MapSite, type MapView, type PartGroup, type Standing } from '../map.types';

const REFRESH_MS = 30_000;
const LINK = 'font-medium break-words text-text-primary underline-offset-2 hover:underline';
const dayOf = (time: string): string => new Date(time).toLocaleDateString('en-GB');

function healthOf(standing: Standing | null): ServiceHealth {
  if (!standing) return 'unknown';
  const shown = shownState(standing);
  return ['UP', 'WELL', 'READ'].includes(shown) ? 'ok' : ['DOWN', 'SILENT', 'TROUBLE', 'BLOCKED', 'BROKEN'].includes(shown) ? 'error' : ['PAUSED', 'NEW', 'NOT_MEASURED'].includes(shown) ? 'unknown' : 'warn';
}
/** Sites lead to their server, and that to its databases and containers. */
function drawingOf({ hosts, elsewhere }: MapView): { nodes: ServiceNode[]; edges: ServiceEdge[] } {
  const siteNode = ({ siteId, name, standing }: MapSite): ServiceNode => ({ id: siteId, name, kind: 'Site', status: healthOf(standing) });
  const parts = hosts.flatMap(({ hostId, parts: groups }) => (['databases', 'containers'] as const).flatMap((group) => groups[group].map((part) => ({ hostId, part, group }))));
  return {
    nodes: [
      ...hosts.flatMap(({ sites }) => sites.map(siteNode)), ...elsewhere.map(siteNode), ...hosts.map(({ hostId, name, standing }): ServiceNode => ({ id: hostId, name, kind: 'Server', status: healthOf(standing) })),
      ...parts.map(({ hostId, part, group }): ServiceNode => ({ id: `${hostId} ${group} ${part.name}`, name: part.name, kind: group === 'databases' ? 'Database' : 'Container', status: part.problem ? 'error' : part.standing ? healthOf(part.standing) : 'ok' })),
    ],
    edges: [...hosts.flatMap(({ hostId, sites }) => sites.map(({ siteId }) => ({ from: siteId, to: hostId }))), ...parts.map(({ hostId, part, group }) => ({ from: hostId, to: `${hostId} ${group} ${part.name}` }))],
  };
}

function Part({ part: { name, watchId, standing, problem } }: { part: MapPart }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
      <span className="min-w-0 break-words text-text-primary">{watchId ? <Link href={`/watches/${watchId}`} className="underline-offset-2 hover:underline">{name}</Link> : name}{problem && <span className="block text-text-secondary">{problem}</span>}</span>
      {standing ? <WatchStateBadge watch={standing} /> : <Badge variant={problem ? 'warning' : 'neutral'}>Not watched</Badge>}
    </li>
  );
}

function SiteLine({ site: { name, watchId, standing, names, project, placedBy, dependsOn, address }, onEdit }: { site: MapSite; onEdit: () => void }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
      <div className="min-w-0">
        <Link href={`/watches/${watchId}`} className={LINK}>{name}</Link>
        {names.map(({ host, certificateEndsAt, registrationEndsAt }) => <p key={host} className="break-words text-text-secondary">{[host, certificateEndsAt && `certificate until ${dayOf(certificateEndsAt)}`, registrationEndsAt && `registered until ${dayOf(registrationEndsAt)}`].filter(Boolean).join(', ')}</p>)}
        {(project || dependsOn.length > 0) && <p className="break-words text-text-secondary">{[project && `Project ${project}`, dependsOn.length > 0 && `depends on ${dependsOn.join(', ')}`].filter(Boolean).join('; ')}</p>}
        <p className="text-text-secondary">{placedBy === 'HAND' ? 'Put here by hand' : placedBy === 'ADDRESS' ? 'Found by its address' : address ? `At ${address}` : 'Address not known yet'}</p>
      </div>
      <span className="flex items-center gap-2">{standing && <WatchStateBadge watch={standing} />}<Button size="sm" variant="outline" aria-label={`Change ${name}`} onClick={onEdit}>Change</Button></span>
    </li>
  );
}

function HostCard({ host: { hostId, name, system, seenAt, standing, parts, sites }, onEdit }: { host: MapHost; onEdit: (site: MapSite) => void }) {
  return (
    <Card title={name} subtitle={system ?? undefined} headerRight={<span className="flex flex-wrap items-center gap-2">{standing && <WatchStateBadge watch={standing} />}<Button as={Link} href={`/servers/${hostId}`} size="sm" variant="outline">To the server</Button></span>}>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
        <section>
          <h3 className="text-sm font-medium text-text-secondary">Sites</h3>
          {sites.length === 0 ? <p className="py-2 text-sm text-text-secondary">None found</p> : <ul className="divide-y divide-border">{sites.map((site) => <SiteLine key={site.siteId} site={site} onEdit={() => onEdit(site)} />)}</ul>}
        </section>
        <div className="space-y-4">
          {(Object.keys(PART_GROUPS) as PartGroup[]).filter((group) => parts[group].length > 0).map((group) => (
            <section key={group}><h3 className="text-sm font-medium text-text-secondary">{PART_GROUPS[group]}</h3><ul className="divide-y divide-border">{parts[group].map((part) => <Part key={part.name} part={part} />)}</ul></section>
          ))}
          {!seenAt && <p className="text-sm text-text-secondary">Its agent has not reported yet.</p>}
          {seenAt && <p className="text-xs text-text-secondary">As of <Time value={seenAt} /></p>}
        </div>
      </div>
    </Card>
  );
}

/** What runs where. */
export function MapList() {
  const { data, error, reload } = useApi<MapView>('/map', REFRESH_MS);
  const [editing, setEditing] = useState<MapSite | null>(null);
  if (!data) return <LoadState error={error} />;
  const { hosts, elsewhere } = data;
  const drawing = drawingOf(data);
  return (
    <div className="space-y-4">
      {error && <AlertBanner variant="warning" message={error} />}
      {/* The same as the lists below, and too small to read on a phone. */}
      {drawing.edges.length > 0 && <div className="hidden md:block"><ServiceMap nodes={drawing.nodes} edges={drawing.edges} height={360} renderSelection={false} messages={{ label: 'What runs where', hint: 'Drag to move, Ctrl and scroll to zoom' }} /></div>}
      {hosts.map((host) => <HostCard key={host.hostId} host={host} onEdit={setEditing} />)}
      <Card title={hosts.length > 0 ? 'Elsewhere, or not known where' : 'Sites'} subtitle="Sites at an address of one of your servers find their place by themselves. For the others, such as those behind Cloudflare, choose the server under Change">
        {elsewhere.length === 0 ? <p className="text-sm text-text-secondary">None</p> : <ul className="divide-y divide-border">{elsewhere.map((site) => <SiteLine key={site.siteId} site={site} onEdit={() => setEditing(site)} />)}</ul>}
      </Card>
      {editing && <SiteDialog siteId={editing.siteId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} onDeleted={() => { setEditing(null); reload(); }} />}
    </div>
  );
}
