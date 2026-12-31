'use client';

import { AlertBanner, Card, StatCard } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { REASONS } from '../watch.messages';
import type { WatchListRow } from '../watch.types';
import { shownState, stateRank, WatchStateBadge } from './WatchStateBadge';

const REFRESH_MS = 15_000;
const TROUBLE = ['DOWN', 'SILENT', 'TROUBLE', 'BLOCKED', 'BROKEN', 'ONE_PLACE', 'SUSPECT', 'SLOW', 'ATTENTION', 'NOT_MEASURED'];

/** How many are well, and by name those that are not. */
export function WatchSummary() {
  const { data, error } = useApi<{ items: WatchListRow[] }>('/watches', REFRESH_MS);
  if (!data) return <LoadState error={error} />;
  const { items } = data;
  if (items.length === 0) return <Card title="Nothing is watched yet"><Link href="/sites" className="text-sm text-text-primary underline">Add your first sites</Link></Card>;
  const count = (...states: string[]): number => items.filter((watch) => states.includes(shownState(watch))).length;
  const trouble = items.filter((watch) => TROUBLE.includes(shownState(watch))).sort((a, b) => stateRank(a) - stateRank(b));
  return (
    <div className="space-y-4">
      {error && <AlertBanner variant="warning" message={error} />}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Up" value={count('UP', 'READ', 'WELL')} />
        <StatCard label="Down" value={count('DOWN', 'SILENT', 'TROUBLE')} />
        <StatCard label="Slow or unclear" value={count('ONE_PLACE', 'SUSPECT', 'SLOW', 'ATTENTION', 'NOT_MEASURED', 'BLOCKED', 'BROKEN')} />
        <StatCard label="Paused or new" value={count('PAUSED', 'NEW')} />
      </div>
      <Card title={trouble.length > 0 ? 'Needs a look' : 'Everything that was checked is up'}>
        {trouble.length > 0 && (
          <ul className="divide-y divide-border">
            {trouble.map((watch) => (
              <li key={watch.watchId} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <Link href={`/watches/${watch.watchId}`} className="min-w-0 break-words text-sm text-text-primary underline-offset-2 hover:underline">{watch.site.name}: {watch.name}</Link>
                <span className="flex items-center gap-3 text-sm text-text-secondary">{watch.lastReason && REASONS[watch.lastReason]}<WatchStateBadge watch={watch} /></span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
