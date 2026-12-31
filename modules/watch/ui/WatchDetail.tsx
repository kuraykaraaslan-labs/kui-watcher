'use client';

import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, DescriptionList, LineChart, PageHeader, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import type { CheckRow } from '@/modules/check/check.types';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { FACT_NAMES } from '@/modules/fact/fact.types';
import { BeatCard } from '@/modules/fact/ui/BeatCard';
import { Uptime } from '@/modules/history/ui/Uptime';
import { STATES } from '@/modules/host/host.topics';
import { HostCharts } from '@/modules/host/ui/HostCharts';
import { StateCards } from '@/modules/host/ui/StateCards';
import { SiteDialog } from '@/modules/site/ui/SiteDialog';
import { SiteNotes } from '@/modules/site/ui/SiteNotes';
import { PictureCard } from '@/modules/picture/ui/PictureCard';
import { PlacesTable } from '@/modules/place/ui/PlacesTable';
import { RecentChanges } from '@/modules/page/ui/RecentChanges';
import { SOURCE_NAMES } from '@/modules/source/source.types';
import { ValueChart } from '@/modules/source/ui/ValueChart';
import { REASONS } from '../watch.messages';
import { rhythmText } from '../watch.rhythm';
import { isPublished, type CheckResult, type WatchDetails, type WatchKind } from '../watch.types';
import { Steps } from './Steps';
import { WatchStateBadge } from './WatchStateBadge';

const REFRESH_MS = 5_000;
/** For the chart; the table loads its own pages. */
const CHART_CHECKS = 100;
const KIND_NAMES: Record<WatchKind, string> = { HTTP: 'Site', PAGE: 'Page', ...SOURCE_NAMES, ...FACT_NAMES, HOST: 'Server' };
/** They are well or not, and have nothing to count. */
const WITHOUT_VALUES = ['REPORTS', 'UNITS', 'HARDWARE', ...Object.keys(STATES)];
const RESULTS: Record<CheckResult, { text: string; variant: 'success' | 'warning' | 'error' | 'neutral' }> = {
  OK: { text: 'Good', variant: 'success' }, SLOW: { text: 'Slow', variant: 'warning' }, FAILED: { text: 'Failed', variant: 'error' }, NOT_MEASURED: { text: 'Not measured', variant: 'neutral' },
};

const COLUMNS: TableColumn<CheckRow>[] = [
  { key: 'startedAt', header: 'Time', render: (row) => <Time value={row.startedAt} /> },
  { key: 'checkResult', header: 'Result', render: ({ checkResult }) => <Badge variant={RESULTS[checkResult].variant}>{RESULTS[checkResult].text}</Badge> },
  { key: 'statusCode', header: 'Status', render: ({ statusCode }) => statusCode ?? '–' },
  { key: 'totalMs', header: 'Duration', align: 'right', render: ({ totalMs }) => <span className="whitespace-nowrap tabular-nums">{totalMs === null ? '–' : `${totalMs} ms`}</span> },
  { key: 'reason', header: 'Reason', render: ({ reason }) => (reason ? REASONS[reason] : '') },
];

/** More about one check. What the other side said is text of strangers and stays text. */
function CheckDetails({ check }: { check: CheckRow }) {
  return (
    <div className="space-y-3 p-2">
      {check.detail && <p className="text-sm break-words text-text-primary">{check.detail}</p>}
      {check.reason === 'WATCHER_AWAY' && <p className="text-sm text-text-secondary">Nothing was measured from <Time value={check.plannedAt} /> to <Time value={check.startedAt} />.</p>}
      <Steps {...check} />
      {check.evidence && (
        <pre tabIndex={0} aria-label="What the other side said" className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-all whitespace-pre-wrap text-text-secondary">
          {`${check.evidence.url}\n${Object.entries(check.evidence.headers).map(([name, value]) => `${name}: ${value}`).join('\n')}\n\n${check.evidence.text}`}
        </pre>
      )}
    </div>
  );
}

export function WatchDetail({ watchId }: { watchId: string }) {
  const router = useRouter();
  const path = `/watches/${encodeURIComponent(watchId)}`;
  const { data: watch, error, reload } = useApi<WatchDetails>(path, REFRESH_MS);
  const { data: checks } = useApi<{ items: CheckRow[] }>(`${path}/checks?limit=${CHART_CHECKS}`, REFRESH_MS);
  const [failure, setFailure] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'SITE' | 'DELETE' | null>(null);
  const [busy, setBusy] = useState(false);

  if (!watch) return <LoadState error={error} />;
  const { site, isPaused } = watch;

  async function act(work: () => Promise<unknown>, then: () => void = reload): Promise<void> {
    setFailure(null);
    setBusy(true);
    try {
      await work();
      then();
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }
  const points = [...(checks?.items ?? [])].reverse().map(({ startedAt, totalMs, checkResult }) => ({ x: startedAt, y: checkResult === 'FAILED' ? null : totalMs }));

  return (
    <div className="space-y-4">
      <PageHeader title={site.name} subtitle={watch.name} badge={<WatchStateBadge watch={watch} />} />
      {/* Not the actions of the header: five of them do not fit beside the title on a phone. */}
      <div className="flex flex-wrap gap-2">
        {watch.health ? <Button as={Link} href={`/servers/${watch.health.hostId}`}>To the server</Button> : <Button disabled={busy || isPaused} onClick={() => void act(() => axiosInstance.post(`${path}/check`))}>Check now</Button>}
        <Button variant="outline" disabled={busy} onClick={() => void act(() => axiosInstance.patch(path, { isPaused: !isPaused }))}>{isPaused ? 'Go on' : 'Pause'}</Button>
        <Button as={Link} href={`/watches/${watchId}/edit`} variant="outline">Change</Button>
        <Button variant="outline" onClick={() => setDialog('SITE')}>About the site</Button>
        <Button variant="outline" onClick={() => setDialog('DELETE')}>Delete</Button>
      </div>
      {error && <AlertBanner variant="warning" message={error} />}
      {failure && <AlertBanner variant="error" message={failure} />}
      {watch.watchState === 'ONE_PLACE' && !isPaused && <AlertBanner variant="warning" title="Down from one place only" message="It fails here, but from another place it works. Perhaps the site blocks the watcher. Nobody is woken for this." />}
      {watch.lastReason && !isPaused && <AlertBanner variant={watch.watchState === 'DOWN' ? 'error' : 'warning'} title={REASONS[watch.lastReason]} message={watch.lastDetail ?? ''} />}
      <Card title="At a glance">
        <DescriptionList columns={2} layout="stacked" items={[
          { label: 'Address', hidden: watch.watchKind === 'HOST', value: watch.fact ? <span className="break-all">{watch.url}</span> : <a href={watch.url} target="_blank" rel="noreferrer noopener" className="break-all underline">{watch.url}</a>, copyValue: watch.watchKind === 'HEARTBEAT' ? undefined : watch.url, wide: true },
          { label: 'Like this since', value: <Time value={watch.stateSince} /> },
          { label: 'Kind', value: KIND_NAMES[watch.watchKind], hidden: watch.watchKind === 'HTTP' },
          { label: 'Rhythm', value: watch.health ? 'With every report of its agent' : rhythmText(watch) },
          { label: watch.watchKind === 'DOMAIN' ? 'Registration ends' : 'Certificate ends', value: watch.endsAt && <Time value={watch.endsAt} />, hidden: !watch.endsAt },
          { label: 'Last check', value: watch.lastCheckAt && <Time value={watch.lastCheckAt} /> },
          { label: 'Next check', hidden: watch.watchKind === 'HOST', value: watch.nextCheckAt && <Time value={watch.nextCheckAt} /> },
          { label: 'Tags', value: site.tags.length > 0 ? <span className="flex flex-wrap gap-1">{site.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span> : null, hidden: site.tags.length === 0 },
        ]} />
      </Card>
      {watch.picture && <PictureCard watchId={watchId} name={site.name} url={watch.url} picture={watch.picture} />}
      <SiteNotes key={`${site.siteId} ${dialog}`} siteId={site.siteId} />
      {watch.health && !WITHOUT_VALUES.includes(watch.health.topic) && <HostCharts hostId={watch.health.hostId} topics={[watch.health.topic]} title="Values" />}
      {watch.health && Object.hasOwn(STATES, watch.health.topic) && <StateCards hostId={watch.health.hostId} topic={watch.health.topic} />}
      {watch.watchKind === 'VALUE' && <ValueChart watchId={watchId} lastCheckAt={watch.lastCheckAt} />}
      {watch.watchKind === 'HEARTBEAT' && <BeatCard watchId={watchId} />}
      {(isPublished(watch.watchKind) || (watch.watchKind === 'DNS' && watch.fact?.expected.length === 0)) && <RecentChanges watchId={watchId} reloadKey={watch.lastCheckAt} />}
      {!isPublished(watch.watchKind) && points.filter(({ y }) => y !== null).length > 1 && (
        <Card title={watch.watchKind === 'HEARTBEAT' ? 'How long it took' : 'Response time'}>
          <LineChart series={[{ id: 'ms', name: 'All steps', data: points }]} xAxis="time" smooth={false} showLegend={false} yMin={0} yFormat={(value) => `${Math.round(value)} ms`} height={200} ariaLabel="Response time of the last checks" />
        </Card>
      )}
      {!isPublished(watch.watchKind) && <Uptime watchId={watchId} />}
      {['HTTP', 'TCP', 'CERTIFICATE', 'DNS'].includes(watch.watchKind) && <PlacesTable watchId={watchId} />}
      <Card title="Checks" subtitle="Kept for 14 days">
        <DataTable<CheckRow>
          mode="server" columns={COLUMNS} searchable={false} pageSize={25} caption="Checks" emptyMessage="Not checked yet" rowId={(row) => row.checkId} reloadKey={watch.lastCheckAt}
          fetchPage={async ({ page, pageSize }) => { const { data } = await axiosInstance.get<{ items: CheckRow[]; total: number }>(`${path}/checks`, { params: { page, limit: pageSize } }); return { rows: data.items, total: data.total }; }}
          renderExpanded={(row) => <CheckDetails check={row} />}
        />
      </Card>
      {watch.sample && (
        <Card title="Sample" subtitle="A good answer, kept to compare with">
          <p className="mb-3 text-sm break-all text-text-secondary"><Time value={watch.sample.takenAt} />, status {watch.sample.status}, {watch.sample.totalMs} ms, {watch.sample.url}</p>
          <pre tabIndex={0} aria-label="Kept sample" className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-all whitespace-pre-wrap text-text-secondary">
            {`${Object.entries(watch.sample.headers).map(([name, value]) => `${name}: ${value}`).join('\n')}\n\n${watch.sample.text}`}
          </pre>
        </Card>
      )}
      {dialog === 'SITE' && <SiteDialog siteId={site.siteId} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} onDeleted={() => router.push('/sites')} />}
      <ConfirmDialog
        open={dialog === 'DELETE'} title="Delete watch" tone="danger" confirmLabel="Delete" busy={busy}
        message={`"${watch.name}" of ${site.name} is deleted with its history. The site stays.`}
        onCancel={() => setDialog(null)} onConfirm={() => void act(() => axiosInstance.delete(path), () => router.push('/sites'))}
      />
    </div>
  );
}
