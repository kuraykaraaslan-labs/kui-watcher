'use client';

import { AlertBanner, Badge, Button, Card, Checkbox, ComboBox, ConfirmDialog, DescriptionList, PageHeader } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { EventCard } from '@/modules/event/ui/EventCard';
import { stateRank, WatchStateBadge } from '@/modules/watch/ui/WatchStateBadge';
import { shownValue, unitTopic } from '../host.topics';
import type { HostDetails } from '../host.types';
import { HostCharts } from './HostCharts';
import { HostNotesCard } from './HostNotesCard';
import { InstallCard } from './InstallCard';
import { OutsideCard } from './OutsideCard';
import { StateCards } from './StateCards';

const REFRESH_MS = 10_000;

export function HostDetail({ hostId }: { hostId: string }) {
  const router = useRouter();
  const path = `/hosts/${encodeURIComponent(hostId)}`;
  const { data: host, error, reload } = useApi<HostDetails>(path, REFRESH_MS);
  const [failure, setFailure] = useState<string | null>(null);
  const [asked, setAsked] = useState<'TOKEN' | 'DELETE' | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [unit, setUnit] = useState<string | null>(null);
  if (!host) return <LoadState error={error} />;
  const { name, about, topics, offers, hints, unread, busiest, units } = host;

  async function act(work: () => Promise<unknown>, then: () => void = reload): Promise<void> {
    setFailure(null);
    setBusy(true);
    try { await work(); then(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setAsked(null); }
  }
  const watchThem = (wanted: string[]): void => void act(() => axiosInstance.post(`${path}/services`, { topics: wanted }), () => { setChosen([]); setUnit(null); reload(); });
  const toggle = (topic: string, isWanted: boolean): void => setChosen(isWanted ? [...chosen, topic] : chosen.filter((one) => one !== topic));
  // After a reload some may be watched already.
  const wanted = chosen.filter((topic) => offers.some((offer) => offer.topic === topic));

  return (
    <div className="space-y-4">
      <PageHeader title={name} subtitle={host.os ?? undefined} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setAsked('TOKEN')}>New token</Button>
        <Button variant="outline" onClick={() => setAsked('DELETE')}>Delete</Button>
      </div>
      {error && <AlertBanner variant="warning" message={error} />}
      {failure && <AlertBanner variant="error" message={failure} />}
      {token && <InstallCard name={name} token={token} />}
      {!host.seenAt && !token && <AlertBanner variant="info" title="It has not reported yet" message="Enter the line on the server that was shown when it was added. If it is lost, make a new token." />}
      <Card title="What is watched">
        <ul className="divide-y divide-border">
          {[...topics].sort((a, b) => stateRank(a) - stateRank(b)).map((topic) => (
            <li key={topic.watchId} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <Link href={`/watches/${topic.watchId}`} className="break-words text-sm font-medium text-text-primary underline-offset-2 hover:underline">{topic.name}</Link>
                {topic.lastDetail && !topic.isPaused && <p className="text-sm break-words text-text-secondary">{topic.lastDetail}</p>}
              </div>
              <WatchStateBadge watch={topic} />
            </li>
          ))}
        </ul>
      </Card>
      {offers.length > 0 && (
        <Card title="Found on it" subtitle="Which of these matter? A chosen one that stops, or is gone, is an incident" headerRight={<Button size="sm" variant="outline" disabled={busy} onClick={() => watchThem(offers.map(({ topic }) => topic))}>Watch all</Button>}>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {offers.map(({ topic, title, problem, needsLogin }) => <Checkbox key={topic} id={`offer-${topic}`} label={title} hint={problem ?? (needsLogin ? 'It answers; more is seen after the step below' : undefined)} checked={chosen.includes(topic)} onChange={(event) => toggle(topic, event.target.checked)} />)}
            </div>
            <Button disabled={busy || wanted.length === 0} onClick={() => watchThem(wanted)}>Watch the chosen ones</Button>
          </div>
        </Card>
      )}
      {units.length > 0 && (
        <Card title="Another service" subtitle="Any unit of systemd by its name: whether it runs, and its memory">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-60 flex-1"><ComboBox id="unit" label="Unit" options={units.map((value) => ({ value, label: value }))} value={unit ?? ''} onChange={(value) => setUnit(value || null)} /></div>
            <Button disabled={busy || !unit} onClick={() => { if (unit) watchThem([unitTopic(unit)]); }}>Watch it</Button>
          </div>
        </Card>
      )}
      {host.seenAt && <StateCards hostId={hostId} />}
      {host.seenAt && <EventCard hostId={hostId} />}
      {host.seenAt && <OutsideCard key={host.outside.chosen.join()} hostId={hostId} outside={host.outside} onDone={reload} />}
      {hints.length > 0 && (
        <Card title="To see more">
          <DescriptionList columns={1} layout="stacked" items={hints.map(({ title, command }) => ({ label: title, value: <code className="text-xs break-all">{command}</code>, copyValue: command }))} />
        </Card>
      )}
      {host.seenAt && <HostCharts hostId={hostId} topics={['LOAD', 'MEMORY', 'DISKS', 'POWER']} title="Course" />}
      <HostNotesCard key={`${host.steps} ${host.notes}`} hostId={hostId} steps={host.steps} notes={host.notes} onSaved={reload} />
      <Card title="About it">
        <DescriptionList columns={2} layout="stacked" items={[
          { label: 'Last report', value: host.seenAt && <Time value={host.seenAt} /> },
          { label: 'Up since', value: host.upSince && <Time value={host.upSince} /> },
          { label: 'System', value: about && `${about.os}, ${about.kernel}` },
          { label: 'Machine', value: about && `${about.cpus} processors, ${shownValue(about.memory, 'B')} of memory${about.machine === 'none' ? '' : `, ${about.machine}`}` },
          { label: 'Addresses', value: about && <span className="flex flex-wrap gap-1">{about.addresses.map((address) => <Badge key={address}>{address}</Badge>)}</span> },
          { label: 'Agent', value: host.agent },
          { label: 'Most memory', value: busiest.memory.map(([program, size]) => `${program} ${size} MB`).join(', '), hidden: busiest.memory.length === 0 },
          { label: 'Most processor', value: busiest.cpu.map(([program, share]) => `${program} ${share}%`).join(', '), hidden: busiest.cpu.length === 0 },
          { label: 'Could not be read', value: unread.join(', '), hidden: unread.length === 0 },
        ]} />
      </Card>
      <ConfirmDialog
        open={asked !== null} busy={busy} tone={asked === 'DELETE' ? 'danger' : undefined} title={asked === 'DELETE' ? 'Delete server' : 'New token'} confirmLabel={asked === 'DELETE' ? 'Delete' : 'Make a new one'}
        message={asked === 'DELETE' ? `"${name}" is deleted with its watches and values. Remove the agent on the server too.` : 'The old token ends at once. Until the new line was entered on the server, it is silent.'}
        onCancel={() => setAsked(null)} onConfirm={() => void (asked === 'DELETE' ? act(() => axiosInstance.delete(path), () => router.push('/servers')) : act(async () => setToken((await axiosInstance.post<{ token: string }>(`${path}/token`)).data.token)))}
      />
    </div>
  );
}
