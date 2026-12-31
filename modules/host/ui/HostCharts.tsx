'use client';

import { AlertBanner, ButtonGroup, Card, DescriptionList, LineChart } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useApi } from '@/libs/axios/use-api';
import { shownValue } from '../host.topics';
import type { Course, HostCourses, Window } from '../host.types';

const WINDOWS = [{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'year', label: 'Year' }];
const REFRESH_MS = 60_000;

function Chart({ course: { key, label, unit, warn, bad, points }, incidents }: { course: Course; incidents: HostCourses['incidents'] }) {
  const last = points.at(-1)?.value ?? null;
  const isIn = (at: string): boolean => incidents.some(({ since, until }) => at >= since && (until === null || at <= until));
  const marked = points.map(({ at, value }) => ({ x: at, y: isIn(at) ? value : null }));
  // A limit far above the line would press the line flat, so it is drawn only when it is near.
  const most = Math.max(...points.map(({ value }) => value ?? 0));
  const thresholds = [{ value: warn, color: 'var(--warning)' }, { value: bad, color: 'var(--error)' }].flatMap((line) => (line.value !== null && line.value <= most * 2 ? [{ value: line.value, color: line.color, style: 'dashed' as const }] : []));
  const limits = [warn === null ? '' : `attention at ${shownValue(warn, unit)}`, bad === null ? '' : `alarm at ${shownValue(bad, unit)}`].filter(Boolean).join(', ');
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium break-all text-text-primary">{label}</span>
        <span className="tabular-nums text-text-secondary">{last === null ? '–' : shownValue(last, unit)}</span>
      </figcaption>
      {points.length > 1 ? (
        <LineChart
          series={[{ id: key, name: label, data: points.map(({ at, value }) => ({ x: at, y: value })) }, ...(marked.some(({ y }) => y !== null) ? [{ id: 'incident', name: 'Incident', data: marked, color: 'var(--error)', strokeWidth: 3, showPoints: true, pointSize: 2 }] : [])]}
          xAxis="time" smooth={false} showLegend={false} yMin={0} yTickCount={3} thresholds={thresholds} yFormat={(value) => shownValue(value, unit)} height={150} ariaLabel={`${label}, now ${last === null ? 'not known' : shownValue(last, unit)}`}
        />
      ) : <p className="text-sm text-text-secondary">The line begins with the next reports.</p>}
      {limits && <p className="mt-1 text-xs text-text-secondary">{limits.charAt(0).toUpperCase() + limits.slice(1)}</p>}
    </figure>
  );
}

function Charts({ hostId, topic, window }: { hostId: string; topic: string; window: Window }) {
  const { data, error } = useApi<HostCourses>(`/hosts/${encodeURIComponent(hostId)}/values?${new URLSearchParams({ topic, window })}`, REFRESH_MS);
  if (error && !data) return <AlertBanner variant="warning" message={error} />;
  const info = Object.entries(data?.info ?? {});
  return (
    <>
      {data?.courses.map((course) => <Chart key={course.key} course={course} incidents={data.incidents} />)}
      {info.length > 0 && <div className="lg:col-span-2"><DescriptionList columns={1} layout="stacked" items={info.map(([label, value]) => ({ label, value }))} /></div>}
    </>
  );
}

/** The values of one thing, or of several, with its incidents in red. */
export function HostCharts({ hostId, topics, title }: { hostId: string; topics: string[]; title: string }) {
  const [window, setWindow] = useState<Window>('day');
  return (
    <Card title={title} headerRight={<ButtonGroup size="sm" variant="outline" items={WINDOWS} value={window} onChange={(value) => setWindow(value as Window)} />}>
      <div className="grid gap-6 lg:grid-cols-2">{topics.map((topic) => <Charts key={topic} hostId={hostId} topic={topic} window={window} />)}</div>
    </Card>
  );
}
