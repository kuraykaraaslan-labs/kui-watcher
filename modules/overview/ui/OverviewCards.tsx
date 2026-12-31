'use client';

import { AlertBanner, Badge, Button, Card } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import type { IncidentRow } from '@/modules/incident/incident.types';
import type { Overview, Point } from '../overview.types';

const REFRESH_MS = 15_000;
const many = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

function Points({ title, points, marksNew = false }: { title: string; points: Point[]; marksNew?: boolean }) {
  if (points.length === 0) return null;
  return (
    <Card title={title}>
      <ul className="divide-y divide-border">
        {points.map(({ key, title: name, detail, since, isNew, href }) => (
          <li key={key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm first:pt-0 last:pb-0">
            <span className="min-w-0"><Link href={href} className="font-medium break-words text-text-primary underline-offset-2 hover:underline">{name}</Link><span className="block break-words text-text-secondary">{detail}</span></span>
            {marksNew ? isNew && <Badge variant="info">New</Badge> : since && <span className="text-text-secondary"><Time value={since} /></span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What to look at, and what is new. If there is neither, one sentence. */
export function OverviewCards() {
  const { data, error } = useApi<Overview>('/overview', REFRESH_MS);
  const { data: incidents } = useApi<{ items: IncidentRow[] }>('/incidents?limit=100', REFRESH_MS);
  if (!data || !incidents) return <LoadState error={error} />;
  const { watches, servers, attention, news } = data;
  const isDown = incidents.items.some(({ closedAt }) => !closedAt);
  if (watches + servers === 0) return <Card title="Nothing is watched yet"><Link href="/sites" className="text-sm text-text-primary underline">Add your first sites</Link></Card>;
  return (
    <div className="space-y-4">
      {error && <AlertBanner variant="warning" message={error} />}
      {!isDown && attention.length === 0 && <AlertBanner variant="success" title="Everything is all right" message={`Watched: ${many(watches, 'thing')} on sites${servers > 0 ? ` and ${many(servers, 'server')}` : ''}.`} />}
      <Points title="Needs attention" points={attention} marksNew />
      <Points title="New since yesterday" points={news} />
      <Button as={Link} href="/wall" variant="outline">Open the wall screen</Button>
    </div>
  );
}
