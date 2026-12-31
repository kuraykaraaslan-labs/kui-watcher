'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ComboBox, DataTable, Input, TagInput, Toggle, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { ownTimeZone, upcoming, zones } from '@/modules/watch/ui/RhythmFields';
import { MaintenanceDTO, type MaintenanceForm, type MaintenanceRow } from '../maintenance.dto';

const COLUMNS: TableColumn<MaintenanceRow>[] = [
  { key: 'name', header: 'Name', render: ({ name, until }) => <span className="flex flex-wrap items-center gap-2">{name}{until && <Badge variant="warning" dot>Now</Badge>}</span> },
  { key: 'startsAt', header: 'When', render: ({ startsAt, endsAt, schedule, timeZone, minutes }) => (startsAt && endsAt ? <><Time value={startsAt} /> to <Time value={endsAt} /></> : `${schedule} (${timeZone}), ${minutes} minutes`) },
  { key: 'tags', header: 'For', render: ({ tags }) => (tags.length === 0 ? 'All sites' : <span className="flex flex-wrap gap-1">{tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span>) },
];
/** The field knows no time zone; the API wants one moment. */
const toMoment = (local: unknown): string | null => (typeof local === 'string' && local ? new Date(local).toISOString() : null);

export function Maintenances() {
  const { data, error, reload } = useApi<{ items: MaintenanceRow[] }>('/maintenances', 30_000);
  const [failure, setFailure] = useState<string | null>(null);
  const { register, control, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<MaintenanceForm>({
    resolver: (values, context, options) => zodResolver(MaintenanceDTO, undefined, { raw: false })({ ...values, startsAt: toMoment(values.startsAt), endsAt: toMoment(values.endsAt) }, context, options as never) as never,
    defaultValues: { name: '', tags: [], repeats: false, startsAt: '', endsAt: '', schedule: '0 3 * * 0', timeZone: ownTimeZone(), minutes: 60 },
  });
  const [repeats, schedule = '', timeZone = 'UTC'] = useWatch({ control, name: ['repeats', 'schedule', 'timeZone'] });
  const next = repeats ? upcoming(schedule, timeZone) : null;
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailure(null);
    try { await work(); reload(); } catch (problem) { setFailure(errorMessage(problem)); }
  };
  const submit = handleSubmit((values) => act(async () => { await axiosInstance.post('/maintenances', values); reset(); }));
  if (!data) return <LoadState error={error} />;
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      <Card title="Planned" subtitle="Sites are checked as always, but nobody is told. What is still down at the end is told then.">
        <DataTable<MaintenanceRow>
          mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Maintenance" rowId={(row) => row.maintenanceId} emptyMessage="Nothing is planned" rowActionsLabel={(row) => `Actions for ${row.name}`}
          rowActions={[{ id: 'delete', label: 'Delete', destructive: true, onClick: ({ maintenanceId }) => void act(() => axiosInstance.delete(`/maintenances/${maintenanceId}`)) }]}
        />
      </Card>
      <Card title="Plan maintenance">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="maintenance-name" label="Name" required placeholder="Update of the server" error={errors.name?.message} {...register('name')} />
            <Controller control={control} name="tags" render={({ field }) => <TagInput id="maintenance-tags" label="Only for sites with these tags" hint="Empty: for all sites" value={field.value ?? []} onChange={field.onChange} error={errors.tags?.message} />} />
          </div>
          <Controller control={control} name="repeats" render={({ field }) => <Toggle id="maintenance-repeats" label="Repeats" checked={field.value ?? false} onChange={field.onChange} />} />
          {repeats ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Input id="maintenance-schedule" label="Begins" required hint={next ? `Next: ${next}` : 'Minute, hour, day of the month, month, day of the week'} error={errors.schedule?.message} {...register('schedule')} />
              <Controller control={control} name="timeZone" render={({ field }) => <ComboBox id="maintenance-zone" label="Time zone" options={zones()} value={field.value ?? ''} onChange={(value) => field.onChange(value ?? '')} error={errors.timeZone?.message} />} />
              <Input id="maintenance-minutes" label="Minutes" type="number" min={1} error={errors.minutes?.message} {...register('minutes')} />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="maintenance-from" label="From" type="datetime-local" required error={errors.startsAt?.message} {...register('startsAt')} />
              <Input id="maintenance-to" label="To" type="datetime-local" required error={errors.endsAt?.message} {...register('endsAt')} />
            </div>
          )}
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Plan</Button>
        </form>
      </Card>
    </div>
  );
}
