'use client';

import { Badge, Card, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useApi } from '@/libs/axios/use-api';
import { Time } from '@/modules/common/ui/Time';
import type { PlaceView } from '../place.types';

const LOOKS: Record<string, { text: string; variant: 'success' | 'warning' | 'error' | 'neutral' }> = { OK: { text: 'Good', variant: 'success' }, SLOW: { text: 'Slow', variant: 'warning' }, FAILED: { text: 'Failed', variant: 'error' }, NOT_MEASURED: { text: 'Not measured', variant: 'neutral' } };
const COLUMNS: TableColumn<PlaceView>[] = [
  { key: 'name', header: 'Place', render: ({ name, isAway }) => <span className="flex flex-wrap items-center gap-2">{name}{isAway && <Badge variant="warning" dot>Away</Badge>}</span> },
  { key: 'lastResult', header: 'Last look', render: ({ lastResult, lastAt }) => (lastResult && lastAt ? <span className="flex flex-wrap items-center gap-2"><Badge variant={LOOKS[lastResult]!.variant}>{LOOKS[lastResult]!.text}</Badge><Time value={lastAt} /></span> : 'None yet') },
  { key: 'medianMs', header: 'Usual duration', align: 'right', render: ({ medianMs }) => <span className="whitespace-nowrap tabular-nums">{medianMs === null ? '–' : `${medianMs} ms`}</span> },
  { key: 'failures', header: 'Failed', align: 'right', render: ({ failures, checks }) => <span className="tabular-nums">{failures} of {checks}</span> },
  { key: 'lastDetail', header: 'Reason', render: ({ lastDetail }) => <span className="break-words">{lastDetail ?? ''}</span> },
];

/** How a watch looks from elsewhere. Without another place there is nothing to show. */
export function PlacesTable({ watchId }: { watchId: string }) {
  const { data } = useApi<{ items: PlaceView[] }>(`/watches/${encodeURIComponent(watchId)}/places`, 30_000);
  if (!data || data.items.length === 0) return null;
  return (
    <Card title="From other places" subtitle="The last day; a look every 5 minutes, and at once when it fails here">
      <DataTable<PlaceView> mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Other places" rowId={({ placeId }) => placeId} />
    </Card>
  );
}
