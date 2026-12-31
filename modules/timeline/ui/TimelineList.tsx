'use client';

import { AlertBanner, Button, Card, CheckboxGroup, Select, Timeline } from '@kuraykaraaslan/kui-react/ui';
import { useEffect, useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import type { HostRow } from '@/modules/host/host.types';
import { GROUPS, type TimelineRow } from '../timeline.types';
import { itemOf } from './item';

const REFRESH_MS = 30_000;
type Answer = { items: TimelineRow[]; before: string | null };

/** Everything that happened, in one line. */
export function TimelineList({ firstGroups }: { firstGroups: string[] }) {
  const [groups, setGroups] = useState(firstGroups);
  const [hostId, setHostId] = useState('');
  const { data: hosts } = useApi<{ items: HostRow[] }>('/hosts');
  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <CheckboxGroup legend="Show only" options={Object.entries(GROUPS).map(([value, { name }]) => ({ value, label: name }))} selected={groups} onChange={setGroups} />
          <Select id="timeline-host" label="Server" options={[{ value: '', label: 'All' }, ...(hosts?.items ?? []).map(({ hostId: value, name }) => ({ value, label: name }))]} value={hostId} onChange={(event) => setHostId(event.target.value)} />
        </div>
      </Card>
      <Rows key={`${groups.join()} ${hostId}`} query={`groups=${groups.join()}&hostId=${hostId}`} />
    </div>
  );
}

/** The newest page over what is there. If more came than fits on it, what is between is not known, so it begins again. */
function merged(known: Answer | null, newest: Answer): Answer {
  const at = known?.items.findIndex(({ id }) => id === newest.items.at(-1)?.id) ?? -1;
  return known && at >= 0 ? { items: [...newest.items, ...known.items.slice(at + 1)], before: known.items.length > at + 1 ? known.before : newest.before } : newest;
}

function Rows({ query }: { query: string }) {
  const [data, setData] = useState<Answer | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const load = (): void => void axiosInstance.get<Answer>(`/timeline?${query}`, { signal: controller.signal })
      .then(({ data: newest }) => { setData((known) => merged(known, newest)); setFailure(null); }, (problem: unknown) => { if (!controller.signal.aborted) setFailure(errorMessage(problem)); });
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { clearInterval(timer); controller.abort(); };
  }, [query]);
  if (!data) return <LoadState error={failure} />;
  const { items, before } = data;
  const more = (): void => {
    setBusy(true);
    axiosInstance.get<Answer>(`/timeline?${query}&before=${encodeURIComponent(before!)}`)
      .then(({ data: next }) => { setData((known) => (known?.before === before ? { items: [...known.items, ...next.items], before: next.before } : known)); setFailure(null); }, (problem: unknown) => setFailure(errorMessage(problem)))
      .finally(() => setBusy(false));
  };
  return (
    <Card>
      <div className="space-y-4">
        {failure && <AlertBanner variant="warning" message={failure} />}
        <Timeline items={items.map(itemOf)} locale="en-GB" emptyMessage="Nothing happened yet." />
        {before && <Button variant="outline" loading={busy} disabled={busy} onClick={more}>Show earlier</Button>}
      </div>
    </Card>
  );
}
