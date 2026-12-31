'use client';

import { AlertBanner, Card } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useApi } from '@/libs/axios/use-api';
import type { ChannelRow } from '@/modules/channel/channel.types';
import type { IncidentRow } from '../incident.types';
import { IncidentBadge, lengthOf, titleOf } from './IncidentList';

const REFRESH_MS = 15_000;

/** What is down now, and whether anybody would hear of it. */
export function IncidentSummary() {
  const { data: incidents } = useApi<{ items: IncidentRow[] }>('/incidents?limit=100', REFRESH_MS);
  const { data: channels } = useApi<{ items: ChannelRow[] }>('/channels', REFRESH_MS);
  const open = incidents?.items.filter(({ closedAt }) => !closedAt) ?? [];
  const broken = channels?.items.filter(({ isActive, lastError }) => isActive && lastError) ?? [];
  return (
    <>
      {channels && !channels.items.some(({ isActive }) => isActive) && <AlertBanner variant="warning" title="Nobody is told when something is down" message="Add a channel under Settings, Who is told." />}
      {broken.length > 0 && <AlertBanner variant="error" title="Messages do not arrive" message={`Does not work: ${broken.map(({ name }) => name).join(', ')}. See Settings, Who is told.`} />}
      {open.length > 0 && (
        <Card title="Going on now">
          <ul className="divide-y divide-border">
            {open.map((incident) => (
              <li key={incident.incidentId} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <Link href={`/incidents/${incident.incidentId}`} className="min-w-0 text-sm break-words text-text-primary underline-offset-2 hover:underline">{titleOf(incident)}</Link>
                <span className="flex items-center gap-3 text-sm text-text-secondary">{lengthOf(incident)}<IncidentBadge incident={incident} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
