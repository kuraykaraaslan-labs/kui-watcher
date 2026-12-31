'use client';

import { Badge, Button, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { axiosInstance } from '@/libs/axios';
import { Time } from '@/modules/common/ui/Time';
import { REASONS } from '@/modules/watch/watch.messages';
import { duration } from '../incident.messages';
import type { IncidentRow } from '../incident.types';

export function IncidentBadge({ incident: { closedAt, acknowledgedAt, announcedAt, plannedUntil, deployment } }: { incident: IncidentRow }) {
  if (closedAt) return <Badge variant="success" dot>Over</Badge>;
  if (!announcedAt && plannedUntil) return <Badge variant="info" dot>During maintenance</Badge>;
  if (!announcedAt && deployment) return <Badge variant="info" dot>During a deployment</Badge>;
  return acknowledgedAt ? <Badge variant="warning" dot>Known</Badge> : <Badge variant="error" dot>Open</Badge>;
}

export function titleOf({ watches }: Pick<IncidentRow, 'watches'>): string {
  const sites = [...new Set(watches.map(({ siteName }) => siteName))];
  return sites.length <= 2 ? sites.join(' and ') : `${sites[0]} and ${sites.length - 1} more`;
}
export const lengthOf = ({ openedAt, closedAt }: IncidentRow, now = new Date()): string => duration(new Date(openedAt), closedAt ? new Date(closedAt) : now);

const COLUMNS: TableColumn<IncidentRow>[] = [
  { key: 'watches', header: 'What', render: (row) => <Link href={`/incidents/${row.incidentId}`} className="font-medium text-text-primary underline-offset-2 hover:underline">{titleOf(row)}</Link> },
  { key: 'closedAt', header: 'State', render: (row) => <IncidentBadge incident={row} /> },
  { key: 'reason', header: 'Reason', render: ({ watches }) => [...new Set(watches.map(({ reason }) => (reason ? REASONS[reason] : 'Failed')))].slice(0, 2).join(', ') },
  { key: 'openedAt', header: 'Began', render: ({ openedAt }) => <Time value={openedAt} /> },
  { key: 'length', header: 'Length', align: 'right', render: (row) => <span className="whitespace-nowrap tabular-nums">{lengthOf(row)}</span> },
];

async function fetchPage({ page, pageSize }: { page: number; pageSize: number }) {
  const { data } = await axiosInstance.get<{ items: IncidentRow[]; total: number }>('/incidents', { params: { page, limit: pageSize } });
  return { rows: data.items, total: data.total };
}

export function IncidentList() {
  return (
    <div className="space-y-4">
      <Button as="a" href="/api/incidents/export" variant="outline" size="sm">All as CSV</Button>
      <DataTable<IncidentRow> mode="server" columns={COLUMNS} fetchPage={fetchPage} pageSize={25} searchable={false} caption="Incidents" rowId={(row) => row.incidentId} emptyMessage="Nothing has gone down so far." />
    </div>
  );
}
