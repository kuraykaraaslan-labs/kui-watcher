'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, DescriptionList, Input, Toggle, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { isPublished, type WatchListRow } from '@/modules/watch/watch.types';
import { StatusPageDTO, type StatusPageForm, type StatusPageInput, type StatusPageRow } from '../status_page.types';

const COLUMNS: TableColumn<StatusPageRow>[] = [
  { key: 'title', header: 'Page' },
  { key: 'slug', header: 'Address', render: ({ slug, isPublished: isOpen }) => (isOpen ? <a href={`/status/${slug}`} target="_blank" rel="noreferrer" className="break-all underline">/status/{slug}</a> : `/status/${slug}`) },
  { key: 'isPublished', header: 'State', render: ({ isPublished: isOpen }) => <Badge variant={isOpen ? 'success' : 'neutral'} dot>{isOpen ? 'Anybody can read it' : 'Not published'}</Badge> },
  { key: 'items', header: 'Shows', render: ({ items }) => items.map(({ label }) => label).join(', ') },
];

/** In Markdown, and a click on it opens the page. */
const badgeText = (slug: string, label: string): string => `[![${label.replace(/[[\]\\\s]+/g, ' ').trim()}](${window.location.origin}/api/badge/${slug}/${encodeURIComponent(label).replace(/[()]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`)})](${window.location.origin}/status/${slug})`;

function StatusPageEditor({ page, watches, onDone }: { page: StatusPageRow | null; watches: WatchListRow[]; onDone: () => void }) {
  const [failure, setFailure] = useState<string | null>(null);
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<StatusPageForm, unknown, StatusPageInput>({
    resolver: zodResolver(StatusPageDTO), defaultValues: page ?? { title: '', slug: '', isPublished: false, showsAddresses: false, showsCauses: false, items: [] },
  });
  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try { await (page ? axiosInstance.put(`/status-pages/${page.statusPageId}`, values) : axiosInstance.post('/status-pages', values)); onDone(); } catch (problem) { setFailure(errorMessage(problem)); }
  });
  const toggle = (name: 'isPublished' | 'showsAddresses' | 'showsCauses', label: string, description: string) => <Controller control={control} name={name} render={({ field }) => <Toggle id={`status-${name}`} label={label} description={description} checked={field.value ?? false} onChange={field.onChange} />} />;
  return (
    <Card title={page ? `Change "${page.title}"` : 'New status page'}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="status-title" label="Title" required placeholder="Our services" error={errors.title?.message} {...register('title')} />
          <Input id="status-slug" label="Address" required hint="It comes after /status/" placeholder="services" error={errors.slug?.message} {...register('slug')} />
        </div>
        <Controller control={control} name="items" render={({ field, fieldState }) => (
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-medium text-text-primary">What it shows, and under which name</legend>
            {watches.map(({ watchId, site, name }) => {
              const chosen = field.value.find((item) => item.watchId === watchId);
              const index = chosen ? field.value.indexOf(chosen) : -1;
              const title = `${site.name}, ${name}`;
              return (
                <div key={watchId} className="grid items-start gap-2 sm:grid-cols-2">
                  <Toggle id={`status-watch-${watchId}`} label={title} checked={Boolean(chosen)} onChange={(isOn) => field.onChange(isOn ? [...field.value, { watchId, label: site.name }] : field.value.filter((item) => item !== chosen))} />
                  {chosen && <Input id={`status-label-${watchId}`} label={`Public name of ${title}`} hideLabel value={chosen.label} error={errors.items?.[index]?.label?.message} onChange={(event) => field.onChange(field.value.map((item) => (item === chosen ? { ...item, label: event.target.value } : item)))} />}
                </div>
              );
            })}
            {watches.length === 0 && <p className="text-sm text-text-secondary">Add a site first.</p>}
            {fieldState.error?.message && <p role="alert" className="text-sm text-error">{fieldState.error.message}</p>}
          </fieldset>
        )} />
        {toggle('showsAddresses', 'Link the addresses', 'Without what stands behind a question mark. Otherwise only the names above are shown')}
        {toggle('showsCauses', 'Show why something failed', 'In a few words like "Timeout"; never the details or your notes')}
        {toggle('isPublished', 'Published', 'Anybody who knows the address can read it. Search engines are asked to leave it out')}
        <div className="flex flex-wrap gap-3"><Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Save</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
      </form>
    </Card>
  );
}

export function StatusPages() {
  const { data, error, reload } = useApi<{ items: StatusPageRow[] }>('/status-pages');
  const { data: watches } = useApi<{ items: WatchListRow[] }>('/watches');
  const [edited, setEdited] = useState<StatusPageRow | 'NEW' | null>(null);
  const [badges, setBadges] = useState<StatusPageRow | null>(null);
  const [removed, setRemoved] = useState<StatusPageRow | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  if (!data || !watches) return <LoadState error={error} />;
  const done = (): void => { setEdited(null); reload(); };
  if (edited) return <StatusPageEditor page={edited === 'NEW' ? null : edited} watches={watches.items.filter(({ watchKind }) => !isPublished(watchKind))} onDone={done} />;
  const remove = async (): Promise<void> => {
    try { await axiosInstance.delete(`/status-pages/${removed!.statusPageId}`); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setRemoved(null); }
  };
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      <Button onClick={() => setEdited('NEW')}>New status page</Button>
      <Card title="Status pages" subtitle="For the people who use your sites. They need no account.">
        <DataTable<StatusPageRow>
          mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Status pages" rowId={({ statusPageId }) => statusPageId} emptyMessage="None" rowActionsLabel={({ title }) => `Actions for ${title}`}
          rowActions={[{ id: 'badges', label: 'Badges', onClick: (row) => setBadges(row) }, { id: 'change', label: 'Change', onClick: (row) => setEdited(row) }, { id: 'delete', label: 'Delete', destructive: true, onClick: (row) => setRemoved(row) }]}
        />
      </Card>
      {badges && (
        <Card title={`Badges of "${badges.title}"`} subtitle={badges.isPublished ? 'For a README: the uptime of the last 90 days, or that it is down' : 'They work once the page is published'}>
          <DescriptionList columns={1} layout="stacked" items={badges.items.map(({ label }) => { const text = badgeText(badges.slug, label); return { label, value: <code className="text-xs break-all">{text}</code>, copyValue: text }; })} />
        </Card>
      )}
      <ConfirmDialog open={removed !== null} title="Delete status page" tone="danger" confirmLabel="Delete" message={`"${removed?.title ?? ''}" is gone for everybody at once.`} onCancel={() => setRemoved(null)} onConfirm={() => void remove()} />
    </div>
  );
}
