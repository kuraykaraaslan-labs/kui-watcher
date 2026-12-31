'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, ComboBox, Input, Modal, Select, TagInput, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { ownTimeZone, zones } from '@/modules/watch/ui/RhythmFields';
import { ChannelDTO, type ChannelForm } from '../channel.dto';
import { CHANNEL_NAMES, type ChannelRow } from '../channel.types';
import { TargetFields } from './TargetFields';

const KINDS = Object.entries(CHANNEL_NAMES).map(([value, label]) => ({ value, label }));

function startOf(channel: ChannelRow | null): ChannelForm {
  if (!channel) return { name: '', channelKind: 'EMAIL', to: '', url: '', secret: '', account: '', from: '', template: '', language: '', say: 'Attention. {sites} is down.', isActive: true, isSlowed: true, isMonthly: true, position: 1, tags: [], remindMinutes: 60, quietFrom: '', quietTo: '', timeZone: ownTimeZone() };
  const { name, channelKind, settings, isActive, isSlowed, isMonthly, position, tags, remindMinutes, quietFrom, quietTo, timeZone } = channel;
  return { name, channelKind, ...settings, to: settings.to.join(', '), url: '', secret: '', isActive, isSlowed, isMonthly, position, tags, remindMinutes: remindMinutes ?? '', quietFrom: quietFrom ?? '', quietTo: quietTo ?? '', timeZone };
}

export function ChannelDialog({ channel, onClose, onSaved }: { channel: ChannelRow | null; onClose: () => void; onSaved: (secret: string | null) => void }) {
  const [failure, setFailure] = useState<string | null>(null);
  // Raw: the server reads the texts of the form itself.
  const form = useForm<ChannelForm>({ resolver: zodResolver(ChannelDTO, undefined, { raw: true }), defaultValues: startOf(channel) });
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = form;
  const kind = useWatch({ control, name: 'channelKind' });
  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      const { data } = await (channel ? axiosInstance.put<{ secret: string | null }>(`/channels/${channel.channelId}`, values) : axiosInstance.post<{ secret: string | null }>('/channels', values));
      onSaved(data.secret);
    } catch (problem) {
      setFailure(errorMessage(problem));
    }
  });
  return (
    <Modal open onClose={onClose} title={channel ? 'Change channel' : 'Add channel'} size="lg">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="channel-name" label="Name" required placeholder="My mail" error={errors.name?.message} {...register('name')} />
          {!channel && <Select id="channel-kind" label="Kind" options={KINDS} {...register('channelKind')} />}
        </div>
        <FormProvider {...form}><TargetFields channel={channel} /></FormProvider>
        <Controller control={control} name="tags" render={({ field }) => <TagInput id="channel-tags" label="Only for sites with these tags" hint="Empty: for all sites" value={field.value ?? []} onChange={field.onChange} error={errors.tags?.message} />} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="channel-remind" label="Remind after minutes" type="number" hint="Empty: never" error={errors.remindMinutes?.message} {...register('remindMinutes')} />
          <Input id="channel-position" label="Order" type="number" min={1} hint="If one does not work, the next one takes over" error={errors.position?.message} {...register('position')} />
          <Input id="channel-quiet-from" label="Quiet from" type="time" hint='Only "down" is told in these hours' error={errors.quietFrom?.message} {...register('quietFrom')} />
          <Input id="channel-quiet-to" label="Quiet to" type="time" error={errors.quietTo?.message} {...register('quietTo')} />
        </div>
        <Controller control={control} name="timeZone" render={({ field }) => <ComboBox id="channel-zone" label="Time zone of the quiet hours" options={zones()} value={field.value ?? ''} onChange={(value) => field.onChange(value ?? '')} error={errors.timeZone?.message} />} />
        {kind === 'EMAIL' && <Controller control={control} name="isMonthly" render={({ field }) => <Toggle id="channel-monthly" label="Summaries" description="On the first day of the month at nine: uptime, incidents, the slowest sites and changes. On Mondays at nine, if there are servers: what was new there and what is still open. In the morning at eight, only if there is something new to look at" checked={field.value ?? true} onChange={field.onChange} />} />}
        <Controller control={control} name="isSlowed" render={({ field }) => <Toggle id="channel-slowed" label="Slow down when there are many" description="After four messages the pauses grow from 5 minutes to an hour, and what comes meanwhile is one message. A site that goes down for the first time waits two minutes at most" checked={field.value ?? true} onChange={field.onChange} />} />
        <Controller control={control} name="isActive" render={({ field }) => <Toggle id="channel-active" label="In use" checked={field.value ?? true} onChange={field.onChange} />} />
        <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>{channel ? 'Save' : 'Add channel'}</Button>
      </form>
    </Modal>
  );
}
