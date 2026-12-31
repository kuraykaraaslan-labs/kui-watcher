'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Modal, TagInput, Textarea } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { ownTimeZone, RhythmFields } from '@/modules/watch/ui/RhythmFields';
import { AddSitesDTO, type AddSitesForm } from '../site.dto';

export function AddSitesDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (message: string) => void }) {
  const [failure, setFailure] = useState<string | null>(null);
  const form = useForm<AddSitesForm>({ resolver: zodResolver(AddSitesDTO, undefined, { raw: true }), defaultValues: { addresses: '', tags: [], rhythm: 'INTERVAL', intervalSeconds: 60, schedule: '0 9 * * 1-5', timeZone: ownTimeZone() } });
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = form;
  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      const { data: { added, skipped } } = await axiosInstance.post<{ added: number; skipped: string[] }>('/sites', values);
      onAdded(`${added} ${added === 1 ? 'site' : 'sites'} added.${skipped.length > 0 ? ` There already: ${skipped.join(', ')}.` : ''}`);
    } catch (problem) {
      setFailure(errorMessage(problem));
    }
  });
  return (
    <Modal open onClose={onClose} title="Add sites" size="lg">
      <FormProvider {...form}>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {failure && <AlertBanner variant="error" message={failure} />}
          <Textarea id="addresses" label="Addresses and names" required rows={6} placeholder={'example.com My website\nhttps://example.com/shop The shop'} hint="One per line; what comes after the address is its name. Each is asked whether it is up; everything else can be set afterwards." error={errors.addresses?.message} {...register('addresses')} />
          <RhythmFields />
          <Controller control={control} name="tags" render={({ field }) => <TagInput id="tags" label="Tags" value={field.value ?? []} onChange={field.onChange} error={errors.tags?.message} />} />
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Add</Button>
        </form>
      </FormProvider>
    </Modal>
  );
}
