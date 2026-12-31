'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Card, Input, Select, Textarea, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { DEFAULT_PAGE_SECONDS, MIN_PAGE_SECONDS } from '@/modules/page/page.dto';
import { NotifyFields } from '@/modules/watch/ui/NotifyFields';
import { ownTimeZone, RhythmFields } from '@/modules/watch/ui/RhythmFields';
import type { WatchDetails } from '@/modules/watch/watch.types';
import { LookSourceDTO, SourceWatchDTO, type SourceLookResult, type SourceWatchForm, type SourceWatchInput } from '../source.dto';
import { SOURCE_NAMES, SourceKindEnum, type SourceKind } from '../source.types';

const LOOK_TIMEOUT_MS = 120_000;
const TIMES = '0 9 * * 1-5';
const KINDS = SourceKindEnum.options.map((value) => ({ value, label: SOURCE_NAMES[value] }));
const ABOUT: Record<SourceKind, string> = {
  FEED: 'New entries of an RSS, Atom or JSON feed. An entry that is edited or moves is not new.',
  SITEMAP: 'New pages of a site, and pages that are gone, from its sitemap.xml.',
  VALUE: 'One value: from JSON, or from a part of a page, for example a price.',
  FILE: 'A new version of a file, for example a price list. If it is a text or a PDF, you also see what is different in it.',
  RELEASE: 'New versions of a project on GitHub or of a package on npm.',
};
const REGISTRIES = [{ value: 'GITHUB', label: 'GitHub, releases' }, { value: 'GITHUB_TAGS', label: 'GitHub, tags' }, { value: 'NPM', label: 'npm' }];
const LEVELS = [{ value: 'PATCH', label: 'Every version' }, { value: 'MINOR', label: 'From 1.2 to 1.3, and larger' }, { value: 'MAJOR', label: 'Only from 1 to 2' }];
const ALARMS = [{ value: 'ANY', label: 'It is another one' }, { value: 'BELOW', label: 'It falls below' }, { value: 'ABOVE', label: 'It rises above' }, { value: 'PERCENT', label: 'It moves by so many percent' }];
const DECIMALS = [{ value: 'AUTO', label: 'Find out' }, { value: 'COMMA', label: '1.299,90' }, { value: 'POINT', label: '1,299.90' }];
const TELLS = [{ value: 'NOW', label: 'At once' }, { value: 'DAILY', label: 'Collected, each morning at 9' }, { value: 'WEEKLY', label: 'Collected, on Mondays at 9' }];

function startOf(watch: WatchDetails | null, siteName: string, watchKind: SourceKind, url: string): SourceWatchForm {
  const source = watch?.source;
  return {
    respectRobots: true, only: '', without: '', path: '', selector: '', alarm: 'ANY', decimal: 'AUTO', registry: 'GITHUB', project: '', level: 'PATCH', hasPreReleases: false, tell: 'NOW', ...source,
    limit: source?.limit ?? '', ...(source ? { only: source.only.join('\n'), without: source.without.join('\n') } : {}),
    watchKind, name: watch?.name ?? 'Anything new?', siteName, url: watch?.url ?? url, rhythm: watch?.schedule ? 'TIMES' : 'INTERVAL', intervalSeconds: watch?.intervalSeconds ?? DEFAULT_PAGE_SECONDS, schedule: watch?.schedule ?? TIMES, timeZone: watch?.timeZone ?? ownTimeZone(), channelIds: watch?.channelIds ?? null,
  };
}

/** What is there now. Strangers wrote it, so it stays text. */
function Found({ look: { problem, title, lines, total, wanted, number } }: { look: SourceLookResult }) {
  if (problem) return <AlertBanner variant="warning" title={problem.title} message={problem.detail} />;
  return (
    <div role="status" className="space-y-2 text-sm">
      <p className="break-words text-text-secondary">
        {title && <span className="font-medium text-text-primary">{title}. </span>}
        {wanted !== null && total !== null && (wanted === total ? `There now: ${total}.` : `There now: ${total}. ${wanted} of them pass the filter.`)}
        {number !== null && `As a number: ${number}`}
      </p>
      {lines.length > 0 && <pre tabIndex={0} aria-label="What is there now" className="max-h-60 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-words whitespace-pre-wrap text-text-secondary">{lines.join('\n')}</pre>}
    </div>
  );
}

/** For a feed, sitemap, value, file or project: what, then when and what for. */
export function SourceForm({ watch, siteName, kind, url }: { watch: WatchDetails | null; siteName: string; kind: SourceKind; url: string }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [look, setLook] = useState<SourceLookResult | null>(null);
  const [isLooking, setLooking] = useState(false);
  const form = useForm<SourceWatchForm, unknown, SourceWatchInput>({ resolver: zodResolver(SourceWatchDTO), defaultValues: startOf(watch, siteName, kind, url) });
  const { register, control, handleSubmit, getValues, setError, clearErrors, formState: { errors, isSubmitting } } = form;
  const [watchKind, alarm, registry] = useWatch({ control, name: ['watchKind', 'alarm', 'registry'] });
  const isList = watchKind === 'FEED' || watchKind === 'SITEMAP';

  async function lookNow(): Promise<void> {
    setFailure(null);
    clearErrors();
    const asked = LookSourceDTO.safeParse(getValues());
    if (!asked.success) { for (const { path, message } of asked.error.issues) setError(path[0] as 'url', { message }); return; }
    setLooking(true);
    try {
      setLook((await axiosInstance.post<SourceLookResult>('/sources/look', getValues(), { timeout: LOOK_TIMEOUT_MS })).data);
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setLooking(false);
    }
  }
  const save = handleSubmit(async (values) => {
    setFailure(null);
    try {
      if (watch) await axiosInstance.put(`/sources/${watch.watchId}`, values);
      const watchId = watch?.watchId ?? (await axiosInstance.post<{ watchId: string }>('/sources', values)).data.watchId;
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
            {!watch && <Select id="watchKind" label="Kind" options={KINDS} {...register('watchKind', { onChange: () => { setLook(null); clearErrors(); } })} />}
            <p className="text-sm text-text-secondary">{ABOUT[watchKind]}</p>
            {watchKind === 'RELEASE' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Select id="registry" label="Where" options={REGISTRIES} {...register('registry')} />
                <Input id="project" label="Project" required placeholder={registry === 'NPM' ? '@scope/name' : 'owner/name'} error={errors.project?.message} {...register('project')} />
                <Select id="level" label="Which" options={LEVELS} {...register('level')} />
                <Controller control={control} name="hasPreReleases" render={({ field }) => <Toggle id="hasPreReleases" label="Also versions for testing" description="Like 2.0.0-beta.1" checked={field.value ?? false} onChange={field.onChange} />} />
              </div>
            ) : (
              <>
                <Input id="url" label="Address" required placeholder={{ FEED: 'https://example.com/feed.xml', SITEMAP: 'https://example.com/sitemap.xml', VALUE: 'https://example.com/product', FILE: 'https://example.com/prices.pdf' }[watchKind]} error={errors.url?.message} {...register('url')} />
                <Controller control={control} name="respectRobots" render={({ field }) => <Toggle id="respectRobots" label="Respect robots.txt" description="In this file a site says what programs may open" checked={field.value ?? true} onChange={field.onChange} />} />
              </>
            )}
            {isList && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Textarea id="only" label="Only with" rows={3} hint={watchKind === 'FEED' ? 'Words, one per line. One of them is enough' : 'Parts of the path, one per line, like /blog/'} error={errors.only?.message} {...register('only')} />
                <Textarea id="without" label="Never with" rows={3} hint="One per line" error={errors.without?.message} {...register('without')} />
              </div>
            )}
            {watchKind === 'VALUE' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input id="path" label="Path in JSON" placeholder="data.items[0].price" hint="If the address answers with JSON" error={errors.path?.message} {...register('path')} />
                <Input id="selector" label="Or a part of the page" placeholder="#price" hint="A CSS selector" error={errors.selector?.message} {...register('selector')} />
                <Select id="alarm" label="Tell me when" options={ALARMS} {...register('alarm')} />
                {alarm !== 'ANY' && <Input id="limit" label={alarm === 'PERCENT' ? 'Percent' : 'Limit'} type="number" step="any" required hint={alarm === 'PERCENT' ? 'Since the value that was told last' : 'Told once, when it is crossed'} error={errors.limit?.message} {...register('limit')} />}
                <Select id="decimal" label="How numbers are written" options={DECIMALS} {...register('decimal')} />
              </div>
            )}
            <Button type="button" variant="outline" loading={isLooking} disabled={isLooking} onClick={() => void lookNow()}>See what is there now</Button>
            {look && <Found look={look} />}
          </div>
        </Card>
        <Card title="2. When, and who is told">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="name" label="Name" required error={errors.name?.message} {...register('name')} />
              {!watch && <Input id="siteName" label="Site" hint="It is added if there is none with this name. Empty: the host or the project" error={errors.siteName?.message} {...register('siteName')} />}
            </div>
            <RhythmFields minSeconds={MIN_PAGE_SECONDS} />
            <div className="grid gap-4 sm:grid-cols-2"><Select id="tell" label="Messages" options={TELLS} {...register('tell')} /></div>
            <NotifyFields watchId={watch?.watchId ?? null} canDepend={false} />
          </div>
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting || isLooking}>{watch ? 'Save' : 'Watch it'}</Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        </div>
      </form>
    </FormProvider>
  );
}
