'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, ConfirmDialog, Input, Modal, TagInput } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { SiteDTO, type SiteForm, type SiteInput } from '../site.dto';

type Props = { site: { siteId: string; name: string; tags: string[] }; onClose: () => void; onSaved: () => void; onDeleted: () => void };

/** Name and tags of a site, another watch for it, and its end. */
export function SiteDialog({ site, onClose, onSaved, onDeleted }: Props) {
  const [failure, setFailure] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<SiteForm, unknown, SiteInput>({ resolver: zodResolver(SiteDTO), defaultValues: { name: site.name, tags: site.tags } });
  const path = `/sites/${site.siteId}`;
  const run = async (work: () => Promise<unknown>, done: () => void): Promise<void> => {
    setFailure(null);
    try { await work(); done(); } catch (problem) { setFailure(errorMessage(problem)); setDeleting(false); }
  };
  if (isDeleting) {
    return <ConfirmDialog open title="Delete site" tone="danger" confirmLabel="Delete" message={`${site.name} is deleted with all its watches and their history.`} onCancel={() => setDeleting(false)} onConfirm={() => void run(() => axiosInstance.delete(path), onDeleted)} />;
  }
  return (
    <Modal open onClose={onClose} title="Name and tags">
      <form onSubmit={(event) => void handleSubmit((values) => run(() => axiosInstance.patch(path, values), onSaved))(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Input id="site-name" label="Name" required error={errors.name?.message} {...register('name')} />
        <Controller control={control} name="tags" render={({ field }) => <TagInput id="site-tags" label="Tags" value={field.value ?? []} onChange={field.onChange} error={errors.tags?.message} />} />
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
