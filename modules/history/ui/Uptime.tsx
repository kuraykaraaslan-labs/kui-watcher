'use client';

import { Button, Card, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useApi } from '@/libs/axios/use-api';
import { cn } from '@/libs/utils/cn';
import { percent } from '../history.decide';
import type { DayRow, History, WindowRow } from '../history.types';

function length(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (ms > 0 && minutes === 0) return `${Math.round(ms / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  return minutes < 2_880 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 1_440)} d ${Math.floor((minutes % 1_440) / 60)} h`;
}
const time = (ms: number) => <span className="whitespace-nowrap tabular-nums">{ms === 0 ? '–' : length(ms)}</span>;
const speed = (ms: number | null) => <span className="whitespace-nowrap tabular-nums">{ms === null ? '–' : `${ms} ms`}</span>;
const COLUMNS: TableColumn<WindowRow>[] = [
  { key: 'days', header: 'Last', render: ({ days }) => <span className="whitespace-nowrap">{days === 1 ? '24 hours' : `${days} days`}</span> },
  { key: 'uptime', header: 'Uptime', align: 'right', render: ({ uptime }) => <span className="font-medium tabular-nums">{percent(uptime)}</span> },
  { key: 'downMs', header: 'Down', align: 'right', render: ({ downMs }) => time(downMs) },
  { key: 'plannedMs', header: 'Maintenance', align: 'right', render: ({ plannedMs }) => time(plannedMs) },
  { key: 'unknownMs', header: 'Not measured', align: 'right', render: ({ unknownMs }) => time(unknownMs) },
  { key: 'medianMs', header: 'Usual answer', align: 'right', render: ({ medianMs }) => speed(medianMs) },
  { key: 'p95Ms', header: '95% within', align: 'right', render: ({ p95Ms }) => speed(p95Ms) },
];
const colorOf = ({ downMs, plannedMs, uptime }: DayRow): string => (downMs > 0 ? 'bg-error' : plannedMs > 0 ? 'bg-info' : uptime === null ? 'bg-border' : 'bg-success');

export function Uptime({ watchId }: { watchId: string }) {
  const path = `/watches/${encodeURIComponent(watchId)}/history`;
  const { data } = useApi<History>(path, 60_000);
  if (!data) return null;
  const { windows, days } = data;
  return (
    <Card title="Uptime" subtitle="Time up of the time measured; maintenance does not count" headerRight={<Button as="a" href={`/api${path}?format=csv`} variant="outline" size="sm">Days as CSV</Button>}>
      <div className="space-y-4">
        <div role="img" aria-label={`The last ${days.length} days: ${days.filter(({ downMs }) => downMs > 0).length} with a failure`} className="flex h-8 items-stretch gap-px">
          {days.map((day) => <span key={day.day} title={`${day.day}: ${percent(day.uptime)}${day.downMs > 0 ? `, down ${length(day.downMs)}` : ''}`} className={cn('min-w-0 flex-1 rounded-sm', colorOf(day))} />)}
        </div>
        <DataTable<WindowRow> mode="static" searchable={false} columns={COLUMNS} rows={windows} caption="Uptime" rowId={({ days: count }) => String(count)} />
      </div>
    </Card>
  );
}
