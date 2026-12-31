'use client';

import { Card, LineChart } from '@kuraykaraaslan/kui-react/ui';
import { useEffect } from 'react';
import { useApi } from '@/libs/axios/use-api';
import type { ValuePoint } from '../source.types';

/** The course of a value. It is stored when it is another one, so it goes on straight until the last check. */
export function ValueChart({ watchId, lastCheckAt }: { watchId: string; lastCheckAt: string | null }) {
  const { data, reload } = useApi<{ items: ValuePoint[] }>(`/sources/${encodeURIComponent(watchId)}/values`);
  useEffect(() => { reload(); }, [reload, lastCheckAt]);
  const items = data?.items ?? [];
  if (items.length === 0) return null;
  const now = items.at(-1)!.value;
  // Two points at each step, so that the line does not slope through values that never were.
  const points = items.flatMap(({ at, value }, index) => [...(index > 0 ? [{ x: at, y: items[index - 1]!.value }] : []), { x: at, y: value }]);
  if (lastCheckAt) points.push({ x: lastCheckAt, y: now });
  return (
    <Card title="Course" subtitle={`Now ${now.toLocaleString('en')}`}>
      {items.length > 1 ? <LineChart series={[{ id: 'value', name: 'Value', data: points }]} xAxis="time" smooth={false} showLegend={false} yFormat={(value) => value.toLocaleString('en')} height={220} ariaLabel="Course of the value" /> : <p className="text-sm text-text-secondary">It has been the same since it is watched.</p>}
    </Card>
  );
}
