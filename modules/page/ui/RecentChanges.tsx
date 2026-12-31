'use client';

import { Card } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useEffect } from 'react';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import type { PageChangeRow } from '../page.types';
import { Excerpt } from './ChangeInbox';

/** The last changes of one page. */
export function RecentChanges({ watchId, reloadKey }: { watchId: string; reloadKey: string | null }) {
  const { data, error, reload } = useApi<{ items: PageChangeRow[]; total: number }>(`/changes?limit=10&watchId=${encodeURIComponent(watchId)}`);
  useEffect(() => { reload(); }, [reload, reloadKey]);
  if (!data) return <LoadState error={error} />;
  return (
    <Card title="Changes" subtitle={data.total > data.items.length ? `The last ${data.items.length} of ${data.total}` : undefined}>
      {data.items.length === 0 ? <p className="text-sm text-text-secondary">Nothing has changed since it is watched.</p> : (
        <ul className="divide-y divide-border">
          {data.items.map((change) => (
            <li key={change.changeId} className="space-y-1 py-2 first:pt-0 last:pb-0">
              <Link href={`/changes/${change.changeId}`} className="text-sm text-text-primary underline underline-offset-2"><Time value={change.foundAt} /></Link>
              <Excerpt change={change} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
