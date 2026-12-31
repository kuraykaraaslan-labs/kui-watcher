'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Card, Input, Select, Textarea, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { RecordTypeEnum } from '@/modules/fetcher/fetcher.types';
import { NotifyFields } from '@/modules/watch/ui/NotifyFields';
import { ownTimeZone, RhythmFields } from '@/modules/watch/ui/RhythmFields';
import type { WatchDetails } from '@/modules/watch/watch.types';
import { FACT_SECONDS, FactWatchDTO, TryFactDTO, type FactTryResult, type FactWatchForm, type FactWatchInput } from '../fact.dto';
import { FACT_NAMES, FactKindEnum, type FactKind } from '../fact.types';

const TRY_TIMEOUT_MS = 60_000;
const KINDS = FactKindEnum.options.map((value) => ({ value, label: FACT_NAMES[value] }));
const TYPES = RecordTypeEnum.options.map((value) => ({ value, label: value }));
const GRACES = [[300, '5 minutes'], [900, '15 minutes'], [1_800, '30 minutes'], [3_600, '1 hour'], [10_800, '3 hours'], [43_200, '12 hours'], [86_400, '1 day']] as const;
const ABOUT: Record<FactKind, string> = {
  CERTIFICATE: 'Is it valid, for this name and complete? You are told 21, 7 and 1 days before it ends. Sites with https have this already; this is for other servers, like mail.',
  DOMAIN: 'When the registration of a name ends, from its registry. Not every registry tells it; then this says so.',
  DNS: 'Whether a record says what it should. Without an expected value, every change is told, for example another name server.',
  TCP: 'Whether a port answers, for example of a mail server.',
  MAIL: 'Whether other mail servers can trust the mail of a domain: SPF, DKIM and DMARC, and whether the server that sends stands on a blocklist. Lists that do not answer to your name server are left out.',
  HEARTBEAT: 'A job, for example a backup, calls a secret address when it is done. If it does not call in time, you are told.',
};
const NAMES: Record<FactKind, string> = { CERTIFICATE: 'Certificate', DOMAIN: 'Registration', DNS: 'DNS record', TCP: 'Does it answer?', MAIL: 'Mail', HEARTBEAT: 'Backup' };

function startOf(watch: WatchDetails | null, siteName: string, watchKind: FactKind): FactWatchForm {
  const fact = watch?.fact;
  return {
    host: '', port: watchKind === 'TCP' ? 25 : 443, greeting: '', recordType: 'A', isExact: false, graceSeconds: 1_800, ...fact, expected: fact?.expected.join('\n') ?? '', selectors: fact?.selectors?.join(' ') ?? '',
    watchKind, name: watch?.name ?? NAMES[watchKind], siteName, rhythm: watch?.schedule ? 'TIMES' : 'INTERVAL', intervalSeconds: watch?.intervalSeconds ?? FACT_SECONDS[watchKind].usual, schedule: watch?.schedule ?? '0 3 * * *', timeZone: watch?.timeZone ?? ownTimeZone(), dependsOnId: watch?.dependsOnId ?? null, channelIds: watch?.channelIds ?? null,
  };
}

/** For a certificate, name, record, port or job. */
export function FactForm({ watch, siteName, kind }: { watch: WatchDetails | null; siteName: string; kind: FactKind }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [found, setFound] = useState<FactTryResult | null>(null);
  const [isTrying, setTrying] = useState(false);
  const form = useForm<FactWatchForm, unknown, FactWatchInput>({ resolver: zodResolver(FactWatchDTO), defaultValues: startOf(watch, siteName, kind) });
  const { register, control, handleSubmit, getValues, setError, clearErrors, reset, formState: { errors, isSubmitting } } = form;
  const watchKind = useWatch({ control, name: 'watchKind' });
  const isJob = watchKind === 'HEARTBEAT';

  async function tryIt(): Promise<void> {
    setFailure(null);
    clearErrors();
    const asked = TryFactDTO.safeParse(getValues());
    if (!asked.success) { for (const { path, message } of asked.error.issues) setError(path[0] as 'host', { message }); return; }
    setTrying(true);
    try {
      setFound((await axiosInstance.post<FactTryResult>('/facts/try', getValues(), { timeout: TRY_TIMEOUT_MS })).data);
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setTrying(false);
    }
  }
  const save = handleSubmit(async (values) => {
    setFailure(null);
    try {
      if (watch) await axiosInstance.put(`/facts/${watch.watchId}`, values);
      const watchId = watch?.watchId ?? (await axiosInstance.post<{ watchId: string }>('/facts', values)).data.watchId;
      router.push(`/watches/${watchId}`);
    } catch (problem) {
      setFailure(errorMessage(problem));
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => void save(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Card title="1. What">
          <div className="space-y-4">
            {!watch && <Select id="watchKind" label="Kind" options={KINDS} {...register('watchKind', { onChange: (event: { target: { value: FactKind } }) => { const { host, siteName: site } = getValues(); setFound(null); reset({ ...startOf(null, site ?? '', event.target.value), host }); } })} />}
            <p className="text-sm text-text-secondary">{ABOUT[watchKind]}</p>
            {!isJob && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input id="host" label={watchKind === 'DOMAIN' ? 'Registered name' : watchKind === 'MAIL' ? 'Domain, as after the @' : 'Name of the server'} required placeholder={{ CERTIFICATE: 'mail.example.com', DOMAIN: 'example.com', DNS: 'example.com', TCP: 'mail.example.com', MAIL: 'example.com' }[watchKind]} error={errors.host?.message} {...register('host')} />
                {(watchKind === 'TCP' || watchKind === 'CERTIFICATE') && <Input id="port" label="Port" type="number" required hint={watchKind === 'CERTIFICATE' ? 'One that speaks TLS from the first byte, like 443, 465 or 993' : 'For example 25, 587 or 22'} error={errors.port?.message} {...register('port')} />}
                {watchKind === 'TCP' && <Input id="greeting" label="It greets with" placeholder="220" hint="What it says first must begin with this. Empty: an open port is enough" error={errors.greeting?.message} {...register('greeting')} />}
                {watchKind === 'DNS' && <Select id="recordType" label="Type" options={TYPES} {...register('recordType')} />}
                {watchKind === 'DNS' && <Textarea id="expected" label="Expected" rows={3} hint="One value per line. Empty: tell every change" error={errors.expected?.message} {...register('expected')} />}
                {watchKind === 'MAIL' && <Input id="selectors" label="Names of the DKIM keys" placeholder="default" hint="What stands before ._domainkey, several with spaces. Empty: DKIM is not looked at" error={errors.selectors?.message} {...register('selectors')} />}
                {watchKind === 'MAIL' && <Textarea id="expected" label="Addresses that send" rows={2} hint="One IPv4 address per line. Empty: those of its mail servers (MX)" error={errors.expected?.message} {...register('expected')} />}
                {watchKind === 'DNS' && <Controller control={control} name="isExact" render={({ field }) => <Toggle id="isExact" label="And nothing else" description="Another value beside the expected ones is a failure too" checked={field.value ?? false} onChange={field.onChange} />} />}
              </div>
            )}
            {!isJob && <Button type="button" variant="outline" loading={isTrying} disabled={isTrying} onClick={() => void tryIt()}>Try it</Button>}
            {found?.problem && <AlertBanner variant="warning" title={found.problem.title} message={found.problem.detail} />}
            {found && !found.problem && <AlertBanner variant="success" title="This would be fine" message={found.ms === null ? '' : `It took ${found.ms} ms.`} />}
            {found && found.shown.length > 0 && <pre tabIndex={0} aria-label="What was found" className="max-h-60 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-words whitespace-pre-wrap text-text-secondary">{found.shown.join('\n')}</pre>}
          </div>
        </Card>
        <Card title={isJob ? '2. When it calls, and who is told' : '2. When, and who is told'}>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="name" label="Name" required error={errors.name?.message} {...register('name')} />
              {!watch && <Input id="siteName" label="Site" required={isJob} hint={isJob ? 'It is added if there is none with this name' : 'It is added if there is none with this name. Empty: the name above'} error={errors.siteName?.message} {...register('siteName')} />}
            </div>
            <RhythmFields minSeconds={FACT_SECONDS[watchKind].least} />
            {isJob && <div className="grid gap-4 sm:grid-cols-2"><Select id="graceSeconds" label="It may be late by" options={GRACES.map(([value, label]) => ({ value: String(value), label }))} hint="Also the longest time from its start to its end" {...register('graceSeconds')} /></div>}
            <NotifyFields watchId={watch?.watchId ?? null} />
          </div>
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting || isTrying}>{watch ? 'Save' : 'Watch it'}</Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        </div>
      </form>
    </FormProvider>
  );
}
