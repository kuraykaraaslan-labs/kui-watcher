'use client';

import { AlertBanner, Badge, Card } from '@kuraykaraaslan/kui-react/ui';
import { useApi } from '@/libs/axios/use-api';
import { Time } from '@/modules/common/ui/Time';
import type { EventRow } from '../event.types';

const REFRESH_MS = 30_000;

/** The last logins and restarts of a server. */
export function EventCard({ hostId }: { hostId: string }) {
  const { data, error } = useApi<{ items: EventRow[] }>(`/hosts/${encodeURIComponent(hostId)}/events`, REFRESH_MS);
  if (error && !data) return <AlertBanner variant="warning" message={error} />;
  if (!data || data.items.length === 0) return null;
  return (
    <Card title="Logins and restarts" subtitle="The same login within an hour is one line. Networks instead of addresses">
      <ul tabIndex={0} aria-label="Logins and restarts" className="max-h-96 divide-y divide-border overflow-auto">
        {data.items.map(({ eventId, at, text, isNew }) => (
          <li key={eventId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="text-text-secondary"><Time value={at} /></span>
            <span className="min-w-0 break-all text-text-primary">{text}</span>
            {isNew && <Badge variant="warning">New</Badge>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
