'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, ConfirmDialog, Input, Modal, Select, TagInput, Textarea } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import type { HostRow } from '@/modules/host/host.types';
import { SiteDTO, type SiteDetails, type SiteForm as SiteFields, type SiteInput } from '../site.dto';

type Actions = { onClose: () => void; onSaved: () => void; onDeleted: () => void };

/** Name and tags of a site, where it runs, what to do when it is down, another watch for it, and its end. */
export function SiteDialog({ siteId, ...actions }: Actions & { siteId: string }) {
  const { data: site, error } = useApi<SiteDetails>(`/sites/${siteId}`);
  const { data: hosts } = useApi<{ items: HostRow[] }>('/hosts');
  return site && hosts ? <SiteForm site={site} hosts={hosts.items} {...actions} /> : <Modal open onClose={actions.onClose} title="About the site"><LoadState error={error} /></Modal>;
}

function SiteForm({ site, hosts, onClose, onSaved, onDeleted }: Actions & { site: SiteDetails; hosts: HostRow[] }) {
  const [failure, setFailure] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<SiteFields, unknown, SiteInput>({ resolver: zodResolver(SiteDTO), defaultValues: { name: site.name, tags: site.tags, hostId: site.hostId ?? '', steps: site.steps, notes: site.notes } });
  const path = `/sites/${site.siteId}`;
  const run = async (work: () => Promise<unknown>, done: () => void): Promise<void> => {
    setFailure(null);
    try { await work(); done(); } catch (problem) { setFailure(errorMessage(problem)); setDeleting(false); }
  };
  if (isDeleting) {
    return <ConfirmDialog open title="Delete site" tone="danger" confirmLabel="Delete" message={`${site.name} is deleted with all its watches and their history.`} onCancel={() => setDeleting(false)} onConfirm={() => void run(() => axiosInstance.delete(path), onDeleted)} />;
  }
  return (
    <Modal open onClose={onClose} title="About the site">
      <form onSubmit={(event) => void handleSubmit((values) => run(() => axiosInstance.patch(path, values), onSaved))(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Input id="site-name" label="Name" required error={errors.name?.message} {...register('name')} />
        <Controller control={control} name="tags" render={({ field }) => <TagInput id="site-tags" label="Tags" value={field.value ?? []} onChange={field.onChange} error={errors.tags?.message} />} />
        {hosts.length > 0 && <Select id="site-host" label="Runs on" hint="Needed only if it is not found by its address" options={[{ value: '', label: 'Found by its address' }, ...hosts.map(({ hostId, name }) => ({ value: hostId, label: name }))]} error={errors.hostId?.message} {...register('hostId')} />}
        <Textarea id="site-steps" label="What to do when it is down" hint="Goes out with the message, so write no passwords here" rows={4} error={errors.steps?.message} {...register('steps')} />
        <Textarea id="site-notes" label="Notes" hint="Shown only in the panel" rows={3} error={errors.notes?.message} {...register('notes')} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Save</Button>
          <Button as={Link} href={`/sites/${site.siteId}/new-watch`} variant="outline">Add another watch</Button>
          <Button as={Link} href={`/pages/new?site=${encodeURIComponent(site.name)}`} variant="outline">Watch a page for changes</Button>
          <Button as={Link} href={`/sources/new?site=${encodeURIComponent(site.name)}`} variant="outline">Watch a feed, value or file</Button>
          <Button as={Link} href={`/facts/new?site=${encodeURIComponent(site.name)}`} variant="outline">Watch a certificate, port or job</Button>
          <Button type="button" variant="danger" onClick={() => setDeleting(true)}>Delete site</Button>
        </div>
      </form>
    </Modal>
  );
}
