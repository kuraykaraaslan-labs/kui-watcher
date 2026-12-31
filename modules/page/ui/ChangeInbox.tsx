'use client';

import { AlertBanner, Badge, Button, DataTable, PageHeader, Select, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { Time } from '@/modules/common/ui/Time';
import { isPublished, type WatchListRow } from '@/modules/watch/watch.types';
import type { PageChangeRow } from '../page.types';

type Shown = 'UNREAD' | 'ALL' | 'KEPT';
const SHOWN = [{ value: 'UNREAD', label: 'Unread' }, { value: 'ALL', label: 'All' }, { value: 'KEPT', label: 'Kept' }];
const NOTHING: Record<Shown, string> = { UNREAD: 'Nothing new.', ALL: 'No page has changed so far.', KEPT: 'Nothing is kept.' };

/** What is new on the pages, the text itself. Strangers wrote it, so it stays text. */
export function Excerpt({ change }: { change: Pick<PageChangeRow, 'addedText' | 'removedText' | 'summary'> }) {
  return (
    <div className="max-w-xl space-y-1 text-xs break-words text-text-secondary">
      {change.summary && <p className="text-text-primary">{change.summary}</p>}
      {change.addedText && <p className="line-clamp-2"><span className="font-medium text-success-fg">New: </span>{change.addedText}</p>}
      {change.removedText && <p className="line-clamp-2"><span className="font-medium text-error-fg">Gone: </span>{change.removedText}</p>}
    </div>
  );
}

const COLUMNS: TableColumn<PageChangeRow>[] = [
  {
    key: 'site', header: 'What', render: (change) => (
      <div className="space-y-1">
        <Link href={`/changes/${change.changeId}`} className={`text-text-primary underline-offset-2 hover:underline ${change.isRead ? '' : 'font-semibold'}`}>{change.site.name}: {change.watch.name}</Link>
        <Excerpt change={change} />
      </div>
    ),
  },
  { key: 'foundAt', header: 'Found', render: ({ foundAt }) => <Time value={foundAt} /> },
  { key: 'isRead', header: 'State', render: ({ isRead, isKept }) => <span className="flex gap-1">{!isRead && <Badge variant="info">New</Badge>}{isKept && <Badge variant="success">Kept</Badge>}</span> },
];

export function ChangeInbox() {
  const [show, setShow] = useState<Shown>('UNREAD');
  const [siteId, setSiteId] = useState('');
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const { data: watches } = useApi<{ items: WatchListRow[] }>('/watches');
  const pages = (watches?.items ?? []).filter(({ watchKind }) => isPublished(watchKind) || watchKind === 'DNS');
  const sites = [...new Map(pages.map(({ site }) => [site.siteId, site.name])).entries()].map(([value, label]) => ({ value, label }));
  const act = (work: () => Promise<unknown>): void => { setFailure(null); work().then(() => setVersion((value) => value + 1), (problem: unknown) => setFailure(errorMessage(problem))); };
  const mark = (changeId: string, marks: object): void => act(() => axiosInstance.patch(`/changes/${changeId}`, marks));
  return (
    <div className="space-y-4">
      <PageHeader title="Changes" />
      {/* Not the actions of the header: they do not fit beside the title on a phone. */}
      <div className="flex flex-wrap gap-2">
        <Button as={Link} href="/pages/new">Watch a page</Button>
        <Button as={Link} href="/sources/new" variant="outline">Watch a feed, value or file</Button>
      </div>
      {failure && <AlertBanner variant="error" message={failure} />}
      <div className="flex flex-wrap items-end gap-3">
        <Select id="show" label="Show" options={SHOWN} value={show} onChange={(event) => setShow(event.target.value as Shown)} />
        <Select id="site" label="Site" options={[{ value: '', label: 'All sites' }, ...sites]} value={siteId} onChange={(event) => setSiteId(event.target.value)} />
        <Button variant="outline" onClick={() => act(() => axiosInstance.post('/changes/read', { siteId: siteId || null }))}>Mark all as read</Button>
      </div>
      <DataTable<PageChangeRow>
        mode="server" columns={COLUMNS} pageSize={25} searchable={false} caption="Changes" rowId={(row) => row.changeId} reloadKey={`${show}${siteId}${version}`} emptyMessage={watches && pages.length === 0 ? 'No page is watched yet. Press "Watch a page".' : NOTHING[show]}
        fetchPage={async ({ page, pageSize }) => { const { data } = await axiosInstance.get<{ items: PageChangeRow[]; total: number }>('/changes', { params: { page, limit: pageSize, show, ...(siteId ? { siteId } : {}) } }); return { rows: data.items, total: data.total }; }}
        rowActionsLabel={(row) => `Actions for ${row.site.name}`}
        rowActions={[
          { id: 'read', label: 'Mark as read', hidden: (row) => row.isRead, onClick: ({ changeId }) => mark(changeId, { isRead: true }) },
          { id: 'unread', label: 'Mark as new', hidden: (row) => !row.isRead, onClick: ({ changeId }) => mark(changeId, { isRead: false }) },
          { id: 'keep', label: 'Keep', hidden: (row) => row.isKept, onClick: ({ changeId }) => mark(changeId, { isKept: true }) },
          { id: 'let-go', label: 'Do not keep', hidden: (row) => !row.isKept, onClick: ({ changeId }) => mark(changeId, { isKept: false }) },
        ]}
      />
    </div>
  );
}
