'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, Checkbox, Input, Select, Spinner, Textarea, Toggle } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { NotifyFields } from '@/modules/watch/ui/NotifyFields';
import { ownTimeZone, RhythmFields } from '@/modules/watch/ui/RhythmFields';
import type { WatchDetails } from '@/modules/watch/watch.types';
import { DEFAULT_PAGE_SECONDS, MIN_BROWSER_SECONDS, MIN_PAGE_SECONDS, PageWatchDTO, type LookResult, type PageWatchForm, type PageWatchInput } from '../page.dto';
import { BrowserFields, NEW_BROWSER } from './BrowserFields';
import type { PageRule, PageTell } from '../page.types';

const TIMES = '0 9 * * 1-5';
/** Three looks with a pause between them; a slow page takes twenty seconds each time. */
const LOOK_TIMEOUT_MS = 100_000;
/** With a browser, which may be busy with another page. */
const BROWSER_LOOK_TIMEOUT_MS = 280_000;
const RULES: { value: PageRule; label: string }[] = [
  { value: 'ANY', label: 'Every change' }, { value: 'ADDED', label: 'Only new text' }, { value: 'CONTAINS', label: 'A text appears' }, { value: 'GONE', label: 'A text goes away' }, { value: 'WORDS', label: 'Only if many words change' },
];
const TELLS: { value: PageTell; label: string }[] = [{ value: 'NOW', label: 'At once' }, { value: 'DAILY', label: 'Collected, each morning at 9' }, { value: 'WEEKLY', label: 'Collected, on Mondays at 9' }];

const linesIn = (value: PageWatchForm['parts']): string[] => (typeof value === 'string' ? value.split('\n') : value ?? []).map((line) => line.trim()).filter(Boolean);
const joined = (value: string[] | undefined): string => (value ?? []).join('\n');
const toggled = (value: PageWatchForm['parts'], line: string, isWanted: boolean): string => joined(isWanted ? [...linesIn(value).filter((other) => other !== line), line] : linesIn(value).filter((other) => other !== line));

function startOf(watch: WatchDetails | null, siteName: string): PageWatchForm {
  const page = watch?.page;
  return {
    name: watch?.name ?? 'Anything new?', siteName, url: watch?.url ?? '', rhythm: watch?.schedule ? 'TIMES' : 'INTERVAL', intervalSeconds: watch?.intervalSeconds ?? DEFAULT_PAGE_SECONDS, schedule: watch?.schedule ?? TIMES, timeZone: watch?.timeZone ?? ownTimeZone(),
    parts: joined(page?.parts), leaveOut: joined(page?.leaveOut), ignore: joined(page?.ignore), rule: page?.rule ?? 'ANY', ruleText: page?.ruleText ?? '', ruleWords: page?.ruleWords ?? 10, tell: page?.tell ?? 'NOW', respectRobots: page?.respectRobots ?? true, browser: page?.browser ?? null, channelIds: watch?.channelIds ?? null,
  };
}

/** What the watcher reads there. Strangers wrote it, so it stays text. */
function Preview({ look }: { look: LookResult }) {
  return (
    <div className="space-y-2">
      <p className="text-sm break-words text-text-secondary">{look.title && <span className="font-medium text-text-primary">{look.title}. </span>}This text is compared: {look.lineCount} {look.lineCount === 1 ? 'line' : 'lines'}{look.lineCount > look.lines.length && `, the first ${look.lines.length} here`}.</p>
      <pre tabIndex={0} aria-label="The text that is compared" className="max-h-72 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-words whitespace-pre-wrap text-text-secondary">{look.lines.join('\n')}</pre>
    </div>
  );
}

/** In three steps: the address, what of the page counts, then when and what for. */
export function PageForm({ watch, siteName }: { watch: WatchDetails | null; siteName: string }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [look, setLook] = useState<LookResult | null>(null);
  const [working, setWorking] = useState<'LOOK' | 'LEARN' | null>(null);
  const [hasLearned, setLearned] = useState(false);
  const form = useForm<PageWatchForm, unknown, PageWatchInput>({ resolver: zodResolver(PageWatchDTO), defaultValues: startOf(watch, siteName) });
  const { register, control, handleSubmit, setValue, getValues, trigger, formState: { errors, isSubmitting } } = form;
  const [parts, ignore, rule, browser] = useWatch({ control, name: ['parts', 'ignore', 'rule', 'browser'] });
  const isOpen = watch !== null || look !== null;

  /** The first look shows the page at once; then two more find out what is different every time. */
  async function lookAt(learn: boolean): Promise<void> {
    if (!await trigger(['url', 'parts', 'leaveOut', 'ignore', 'browser'])) return;
    setFailure(null);
    const { url, parts: chosen, leaveOut, ignore: patterns, respectRobots, browser: inBrowser } = getValues();
    const ask = async (isLearning: boolean): Promise<LookResult> => (await axiosInstance.post<LookResult>('/pages/look', { url, parts: chosen, leaveOut, ignore: isLearning ? '' : patterns, respectRobots, browser: inBrowser, learn: isLearning }, { timeout: inBrowser ? BROWSER_LOOK_TIMEOUT_MS : LOOK_TIMEOUT_MS })).data;
    try {
      setWorking('LOOK');
      const seen = await ask(false);
      setLook(seen);
      if (!learn || seen.problem) return;
      setWorking('LEARN');
      const { patterns: found, unstable } = await ask(true);
      setLook({ ...seen, patterns: found, unstable });
      setLearned(true);
      setValue('ignore', joined([...new Set([...linesIn(getValues('ignore')), ...found])]));
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setWorking(null);
    }
  }
  const save = handleSubmit(async (values) => {
    setFailure(null);
    try {
      if (watch) await axiosInstance.put(`/pages/${watch.watchId}`, values);
      const watchId = watch?.watchId ?? (await axiosInstance.post<{ watchId: string }>('/pages', values)).data.watchId;
      router.push(`/watches/${watchId}`);
    } catch (problem) {
      setFailure(errorMessage(problem));
    }
  });
  const chosen = linesIn(parts);
  const ignored = linesIn(ignore);

  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => { event.preventDefault(); void (isOpen ? save() : lookAt(true)); }} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Card title="1. The page">
          <div className="space-y-4">
            <Input id="url" label="Address" required placeholder="https://example.com/news" error={errors.url?.message} {...register('url')} />
            <Controller control={control} name="respectRobots" render={({ field }) => <Toggle id="respectRobots" label="Respect robots.txt" description="In this file a site says what programs may open" checked={field.value ?? true} onChange={field.onChange} />} />
            {(browser || look?.hasBrowser) && <BrowserFields />}
            <Button type="button" variant={isOpen ? 'outline' : 'primary'} loading={working === 'LOOK'} disabled={working !== null} onClick={() => void lookAt(!hasLearned)}>{look ? 'Look again' : 'Look at the page'}</Button>
            {look?.problem && !look.needsBrowser && <AlertBanner variant="warning" title={look.problem.title} message={`${look.problem.detail}${look.isAllowed ? '' : ' You can switch this off above if you may open it.'}`} />}
            {look?.needsBrowser && !browser && (
              <div className="space-y-2">
                <AlertBanner variant="info" title="There is almost no text" message={look.hasBrowser ? 'Probably scripts fill this page. A browser can run them.' : 'Probably scripts fill this page. For that a browser is needed, and there is none on this server; docs/INSTALL.md tells how to add it.'} />
                {look.hasBrowser && <Button type="button" variant="outline" size="sm" disabled={working !== null} onClick={() => { setValue('browser', NEW_BROWSER); void lookAt(true); }}>Look again with a browser</Button>}
              </div>
            )}
            {look && look.feeds.length > 0 && <AlertBanner variant="info" title="This page has a feed" message="A feed lists new entries exactly, and is lighter for both sides." />}
            {look && look.feeds.length > 0 && <div className="flex flex-wrap gap-2">{look.feeds.map(({ title, url }) => <Button key={url} as={Link} variant="outline" size="sm" href={`/sources/new?${new URLSearchParams({ kind: 'FEED', url, site: getValues('siteName') ?? '' })}`}>Watch the feed instead: {(title || url).slice(0, 80)}</Button>)}</div>}
          </div>
        </Card>
        {isOpen && (
          <Card title="2. What of it counts">
            <div className="space-y-4">
              {look && <Preview look={look} />}
              {look && look.outline.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-sm font-medium text-text-primary">Parts of the page</legend>
                  <p className="text-xs text-text-secondary">Choose nothing to watch the whole page without its menus. After a choice, press &quot;Look again&quot;.</p>
                  <div className="max-h-80 space-y-3 overflow-auto rounded-lg border border-border p-3">
                    {look.outline.map(({ selector, sample, chars }, index) => (
                      <div key={selector}>
                        <Checkbox id={`part-${index}`} label={selector} checked={chosen.includes(selector)} onChange={(event) => setValue('parts', toggled(parts, selector, event.target.checked), { shouldValidate: true })} />
                        <p className="ml-6 text-xs break-words text-text-secondary">{sample}{chars > sample.length && ` ... (${chars} letters)`}</p>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Textarea id="parts" label="Watch only" rows={3} hint="CSS selectors, one per line. Empty: the whole page" error={errors.parts?.message} {...register('parts')} />
                <Textarea id="leaveOut" label="Leave out" rows={3} hint="CSS selectors, one per line, for example .related" error={errors.leaveOut?.message} {...register('leaveOut')} />
              </div>
              {working === 'LEARN' && <p role="status" className="flex items-center gap-2 text-sm text-text-secondary"><Spinner size="sm" /> Looking twice more, to find out what is different every time.</p>}
              {hasLearned && look && (
                <div className="space-y-2 text-sm">
                  {look.patterns.length + look.unstable.length === 0 && <p className="text-text-secondary">Three looks gave the same text, so there is nothing to ignore.</p>}
                  {look.patterns.length > 0 && <p className="text-text-secondary">These were different at every look, so they are ignored:</p>}
                  {look.patterns.map((pattern, index) => <Checkbox key={pattern} id={`pattern-${index}`} label={pattern} checked={ignored.includes(pattern)} onChange={(event) => setValue('ignore', toggled(ignore, pattern, event.target.checked), { shouldValidate: true })} />)}
                  {look.unstable.length > 0 && <p className="break-words text-text-secondary">These lines were other ones at every look. If they are a part of the page, leave it out: {look.unstable.slice(0, 5).map((line) => <Badge key={line} className="mr-1">{line.slice(0, 60)}</Badge>)}</p>}
                </div>
              )}
              <Textarea id="ignore" label="Ignore" rows={3} hint="Regular expressions, one per line. What fits is taken out of each line" error={errors.ignore?.message ?? errors.ignore?.root?.message} {...register('ignore')} />
            </div>
          </Card>
        )}
        {isOpen && (
          <Card title="3. When, and what for">
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input id="name" label="Name" required placeholder="Anything new?" error={errors.name?.message} {...register('name')} />
                {!watch && <Input id="siteName" label="Site" hint="It is added if there is none with this name. Empty: the host" error={errors.siteName?.message} {...register('siteName')} />}
              </div>
              <RhythmFields minSeconds={browser ? MIN_BROWSER_SECONDS : MIN_PAGE_SECONDS} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Select id="rule" label="Tell me about" options={RULES} {...register('rule')} />
                {(rule === 'CONTAINS' || rule === 'GONE') && <Input id="ruleText" label="Text" required hint="Large and small letters are the same" error={errors.ruleText?.message} {...register('ruleText')} />}
                {rule === 'WORDS' && <Input id="ruleWords" label="At least so many words" type="number" hint="Small changes are added up" error={errors.ruleWords?.message} {...register('ruleWords')} />}
                <Select id="tell" label="Messages" options={TELLS} {...register('tell')} />
              </div>
              <NotifyFields watchId={watch?.watchId ?? null} canDepend={false} />
            </div>
          </Card>
        )}
        {isOpen && (
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={isSubmitting} disabled={isSubmitting || working !== null}>{watch ? 'Save' : 'Watch this page'}</Button>
            <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
          </div>
        )}
      </form>
    </FormProvider>
  );
}
