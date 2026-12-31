'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Card, Input, Select, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { Time } from '@/modules/common/ui/Time';
import { DEFAULT_INTERVAL_SECONDS, DEFAULT_SLOW_MS, WatchSettingsDTO, type WatchSettingsForm, type WatchSettingsInput } from '../watch.dto';
import type { WatchDetails } from '../watch.types';
import { NotifyFields } from './NotifyFields';
import { ownTimeZone, RhythmFields } from './RhythmFields';
import { TrialResult, type Trial } from './TrialResult';

const METHODS = ['GET', 'HEAD', 'POST'].map((value) => ({ value, label: value }));
const TIMES = '0 9 * * 1-5';
/** The check itself may take 20 seconds. */
const TRIAL_TIMEOUT_MS = 30_000;

function startOf(watch: WatchDetails | null): WatchSettingsForm {
  if (!watch) return { name: 'Is it up?', url: '', rhythm: 'INTERVAL', intervalSeconds: DEFAULT_INTERVAL_SECONDS, schedule: TIMES, timeZone: ownTimeZone(), method: 'GET', followRedirects: true, expectedStatus: '200-299', mustContain: '', mustNotContain: '', slowMs: DEFAULT_SLOW_MS, headers: [], dependsOnId: null, channelIds: null };
  const { name, url, intervalSeconds, schedule, timeZone, settings, headerNames, dependsOnId, channelIds } = watch;
  return {
    name, url, rhythm: schedule ? 'TIMES' : 'INTERVAL', intervalSeconds: intervalSeconds ?? DEFAULT_INTERVAL_SECONDS, schedule: schedule ?? TIMES, timeZone: timeZone ?? ownTimeZone(),
    ...settings, slowMs: settings.slowMs ?? '', headers: headerNames.map((header) => ({ name: header, value: null })), dependsOnId, channelIds,
  };
}

/** For a new watch of a site, or to change one. */
export function WatchForm({ siteId, watch }: { siteId: string; watch: WatchDetails | null }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [isKept, setKept] = useState(false);
  const [isTrying, setTrying] = useState(false);
  const form = useForm<WatchSettingsForm, unknown, WatchSettingsInput>({ resolver: zodResolver(WatchSettingsDTO), defaultValues: startOf(watch) });
  const { register, control, handleSubmit, setValue, formState: { errors, isSubmitting } } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'headers' });

  const save = handleSubmit(async (values) => {
    setFailure(null);
    try {
      if (watch) await axiosInstance.put(`/watches/${watch.watchId}`, values);
      const watchId = watch?.watchId ?? (await axiosInstance.post<{ watchId: string }>(`/sites/${siteId}/watches`, values)).data.watchId;
      router.push(`/watches/${watchId}`);
    } catch (problem) {
      setFailure(errorMessage(problem));
    }
  });
  /** Kept unless the owner says no; an answer that failed is no example. */
  const keep = ({ verdict, answer }: Trial, isKept = verdict.result !== 'FAILED'): void => {
    setKept(isKept);
    setValue('sample', isKept && answer.status !== null ? { takenAt: new Date().toISOString(), url: answer.url, status: answer.status, headers: answer.headers, text: answer.text, totalMs: answer.steps.total } : undefined);
  };
  const tryIt = handleSubmit(async (settings) => {
    setFailure(null);
    setTrial(null);
    setTrying(true);
    try {
      const { data } = await axiosInstance.post<Trial>('/watches/try', { watchId: watch?.watchId ?? null, settings }, { timeout: TRIAL_TIMEOUT_MS });
      setTrial(data);
      keep(data);
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setTrying(false);
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => void save(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Card title="What and when">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="name" label="Name" required placeholder="Is it up?" error={errors.name?.message} {...register('name')} />
              <Input id="url" label="Address" required placeholder="https://example.com/" error={errors.url?.message} {...register('url')} />
            </div>
            <RhythmFields />
          </div>
        </Card>
        <Card title="What counts as working">
          <div className="mb-4 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" loading={isTrying} disabled={isSubmitting} onClick={() => void tryIt()}>Fetch a sample</Button>
              <p className="text-sm text-text-secondary">{watch?.sample ? <>The stored sample is from <Time value={watch.sample.takenAt} />. A new one takes its place.</> : 'Asks the address once, with the settings of this page, and shows the answer.'}</p>
            </div>
            {trial && (
              <>
                <TrialResult trial={trial} onStatus={(status) => setValue('expectedStatus', status, { shouldValidate: true })} onText={(text) => setValue('mustContain', text, { shouldValidate: true })} />
                {trial.answer.status !== null && <Toggle id="keepSample" label="Save this answer with the watch" description="To compare with later, when something fails" checked={isKept} onChange={(value) => keep(trial, value)} />}
              </>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="expectedStatus" label="Status" hint="For example 200-299, 401" error={errors.expectedStatus?.message} {...register('expectedStatus')} />
            <Input id="slowMs" label="Slow from, in milliseconds" type="number" hint="Judged over three checks. Empty: never slow" error={errors.slowMs?.message} {...register('slowMs')} />
            <Input id="mustContain" label="Text that must be there" hint="Exactly as in the source of the page" error={errors.mustContain?.message} {...register('mustContain')} />
            <Input id="mustNotContain" label="Text that must not be there" error={errors.mustNotContain?.message} {...register('mustNotContain')} />
          </div>
        </Card>
        <Card title="How it asks">
          <div className="space-y-4">
            <div className="grid items-center gap-4 sm:grid-cols-2">
              <Select id="method" label="Method" options={METHODS} {...register('method')} />
              <Controller control={control} name="followRedirects" render={({ field }) => <Toggle id="followRedirects" label="Follow redirects" checked={field.value ?? true} onChange={field.onChange} />} />
            </div>
            {fields.map((field, index) => {
              const isStored = watch !== null && field.value === null;
              return (
                <div key={field.id} className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <Input id={`header-${index}-name`} label="Header" readOnly={isStored} placeholder="Authorization" error={errors.headers?.[index]?.name?.message} className="sm:flex-1" {...register(`headers.${index}.name`)} />
                  <Input id={`header-${index}-value`} label="Value" type="password" autoComplete="off" placeholder={isStored ? 'Stored; type to replace' : ''} error={errors.headers?.[index]?.value?.message} className="sm:flex-1" {...register(`headers.${index}.value`, { setValueAs: (value: string | null) => (isStored && !value ? null : value ?? '') })} />
                  <Button type="button" variant="outline" className="sm:mt-6" onClick={() => remove(index)}>Remove</Button>
                </div>
              );
            })}
            {errors.headers?.root?.message && <AlertBanner variant="error" message={errors.headers.root.message} />}
            <Button type="button" variant="outline" onClick={() => append({ name: '', value: '' })}>Add header</Button>
            <p className="text-sm text-text-secondary">Values are stored encrypted, are never shown again, and are never sent to another host.</p>
          </div>
        </Card>
        <Card title="Who is told"><NotifyFields watchId={watch?.watchId ?? null} /></Card>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isSubmitting && !isTrying} disabled={isSubmitting}>{watch ? 'Save' : 'Add watch'}</Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        </div>
      </form>
    </FormProvider>
  );
}
