'use client';

import { AlertBanner, Badge, Button, DataTable, PageHeader, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { PictureThumb } from '@/modules/picture/ui/PictureCard';
import { RecentChecks } from '@/modules/watch/ui/RecentChecks';
import { stateRank, stateText, WatchStateBadge } from '@/modules/watch/ui/WatchStateBadge';
import { rhythmText } from '@/modules/watch/watch.rhythm';
import type { WatchListRow } from '@/modules/watch/watch.types';
import { AddSitesDialog } from './AddSitesDialog';
import { SiteDialog } from './SiteDialog';

const REFRESH_MS = 10_000;
const shortAddress = (url: string): string => url.replace(/^https:\/\//, '').replace(/\/$/, '');

const COLUMNS: TableColumn<WatchListRow>[] = [
  {
    key: 'site', header: 'Site', sortable: true, sortValue: ({ site }) => site.name, searchValue: ({ site, name, url }) => `${site.name} ${name} ${url}`,
    render: ({ watchId, site, name, url, picture }) => (
      <div className="flex items-start gap-3">
        <PictureThumb watchId={watchId} picture={picture} />
        <div>
          <Link href={`/watches/${watchId}`} className="font-medium text-text-primary underline-offset-2 hover:underline">{site.name}</Link>
          <p className="max-w-xs text-xs break-all text-text-secondary">{shortAddress(url)}</p>
          <p className="text-xs text-text-secondary">{name}</p>
        </div>
      </div>
    ),
  },
  { key: 'watchState', header: 'State', sortable: true, sortValue: stateRank, searchValue: stateText, render: (watch) => <WatchStateBadge watch={watch} /> },
  { key: 'recent', header: 'Last checks', searchable: false, render: ({ recent }) => <RecentChecks recent={recent} /> },
  { key: 'lastMs', header: 'Response', align: 'right', sortable: true, searchable: false, render: ({ lastMs }) => <span className="whitespace-nowrap tabular-nums">{lastMs === null ? '–' : `${lastMs} ms`}</span> },
  { key: 'intervalSeconds', header: 'Rhythm', searchable: false, render: (watch) => <span className="whitespace-nowrap">{rhythmText(watch)}</span> },
  { key: 'tags', header: 'Tags', searchValue: ({ site }) => site.tags.join(' '), render: ({ site }) => <span className="flex flex-wrap gap-1">{site.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span> },
];

export function SiteList() {
  const { data, error, reload } = useApi<{ items: WatchListRow[] }>('/watches', REFRESH_MS);
  const [isAdding, setAdding] = useState(false);
  const [editing, setEditing] = useState<WatchListRow['site'] | null>(null);
  const [message, setMessage] = useState<{ variant: 'success' | 'error'; text: string } | null>(null);

  const act = (work: () => Promise<unknown>, text: string): void => {
    work().then(() => { setMessage({ variant: 'success', text }); reload(); }, (problem: unknown) => setMessage({ variant: 'error', text: errorMessage(problem) }));
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Sites" />
      {/* Not the actions of the header: they do not fit beside the title on a phone. */}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAdding(true)}>Add sites</Button>
        <Button as={Link} href="/pages/new" variant="outline">Watch a page</Button>
        <Button as={Link} href="/sources/new" variant="outline">Watch a feed, value or file</Button>
        <Button as={Link} href="/facts/new" variant="outline">Watch a certificate, port or job</Button>
      </div>
      {message && <AlertBanner variant={message.variant} message={message.text} />}
      {data && error && <AlertBanner variant="warning" message={error} />}
      {data ? (
        <DataTable<WatchListRow>
          mode="paginated" pageSize={50} columns={COLUMNS} rows={data.items.filter(({ watchKind }) => watchKind !== 'HOST')} caption="Watches" rowId={(row) => row.watchId} defaultSort={[{ key: 'watchState', dir: 'asc' }]}
          searchPlaceholder="Name, address, state or tag" emptyMessage="Nothing is watched yet. Add your first sites."
          rowActionsLabel={(row) => `Actions for ${row.site.name}`}
          rowActions={[
            { id: 'check', label: 'Check now', disabled: (row) => row.isPaused, onClick: ({ watchId, site }) => act(() => axiosInstance.post(`/watches/${watchId}/check`), `${site.name} is being checked.`) },
            { id: 'pause', label: 'Pause', hidden: (row) => row.isPaused, onClick: ({ watchId, site }) => act(() => axiosInstance.patch(`/watches/${watchId}`, { isPaused: true }), `${site.name} is paused.`) },
            { id: 'go-on', label: 'Go on', hidden: (row) => !row.isPaused, onClick: ({ watchId, site }) => act(() => axiosInstance.patch(`/watches/${watchId}`, { isPaused: false }), `${site.name} is watched again.`) },
            { id: 'name', label: 'About the site', onClick: ({ site }) => setEditing(site) },
            { id: 'edit', label: 'Change', href: ({ watchId }) => `/watches/${watchId}/edit` },
          ]}
        />
      ) : <LoadState error={error} />}
      {editing && <SiteDialog siteId={editing.siteId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} onDeleted={() => { setEditing(null); reload(); }} />}
      {isAdding && <AddSitesDialog onClose={() => setAdding(false)} onAdded={(text) => { setAdding(false); setMessage({ variant: 'success', text }); reload(); }} />}
    </div>
  );
}
