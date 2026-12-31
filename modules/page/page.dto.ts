import { z } from 'zod';
import { FetchAnswerSchema } from '@/modules/fetcher/fetcher.types';
import { RhythmSchema, UrlSchema } from '@/modules/watch/watch.dto';
import { isSchedule, isTimeZone, nextTime } from '@/modules/watch/watch.rhythm';
import { PageRuleEnum, PageTellEnum } from './page.types';

/** These are pages of others, so they are not asked more often. */
export const MIN_PAGE_SECONDS = 300;
/** A browser costs both sides more. */
export const MIN_BROWSER_SECONDS = 900;
export const DEFAULT_PAGE_SECONDS = 21_600;

/** One per line, as in the form, or a list. */
export const lines = (most: number, length: number) => z.union([z.string().transform((text) => text.split('\n')), z.array(z.string())])
  .transform((list) => [...new Set(list.map((line) => line.trim()).filter(Boolean))]).pipe(z.array(z.string().max(length, `Use at most ${length} letters`)).max(most, `Use at most ${most}`));

export function isPattern(text: string): boolean {
  try { return Boolean(new RegExp(text, 'giu')); } catch { return false; }
}
const PatternSchema = z.string().trim().min(1).max(1_000).refine(isPattern, 'This is not a regular expression');

const SelectorSchema = z.string().trim().max(500, 'Use at most 500 letters').default('');
const BrowserDTO = z.object({ waitFor: SelectorSchema, clickAway: SelectorSchema, region: SelectorSchema, tolerance: z.coerce.number<number | string>().min(0, 'Use at least 0').max(90, 'Use at most 90').default(2) });

const ReadingSchema = z.object({
  url: UrlSchema,
  parts: lines(20, 500).default([]),
  leaveOut: lines(50, 500).default([]),
  ignore: lines(100, 1_000).refine((list) => list.every(isPattern), 'One of these is not a regular expression').default([]),
  respectRobots: z.boolean().default(true),
  browser: BrowserDTO.nullable().default(null),
});

/** Two times in a row that are too close, among the next ones. */
export function isTooOften(schedule: string, timeZone: string, seconds = MIN_PAGE_SECONDS): boolean {
  let last = nextTime(schedule, timeZone, new Date());
  for (let i = 0; i < 60; i++) {
    const next = nextTime(schedule, timeZone, last);
    if (next.getTime() - last.getTime() < seconds * 1000) return true;
    last = next;
  }
  return false;
}

export const PageWatchDTO = z.object({
  ...RhythmSchema.shape,
  ...ReadingSchema.shape,
  intervalSeconds: z.coerce.number<number | string>().int().min(MIN_PAGE_SECONDS, 'Use at least 5 minutes: it is a page of others').max(30 * 86_400, 'Use at most 30 days').default(DEFAULT_PAGE_SECONDS),
  name: z.string().trim().min(1, 'Enter a name').max(100),
  /** Of the site that it belongs to; a new one is made if there is none. Only when it is added. */
  siteName: z.string().trim().max(200).default(''),
  rule: PageRuleEnum.default('ANY'),
  ruleText: z.string().trim().max(200).default(''),
  ruleWords: z.coerce.number<number | string>().int().min(1, 'Use at least 1').max(100_000).default(10),
  tell: PageTellEnum.default('NOW'),
  channelIds: z.array(z.uuid()).max(100).nullable().default(null),
}).superRefine(({ rhythm, intervalSeconds, schedule, timeZone, rule, ruleText, browser }, context) => {
  const issue = (path: string, message: string): void => context.addIssue({ code: 'custom', path: [path], message });
  if (rhythm === 'TIMES') {
    if (!isSchedule(schedule)) issue('schedule', 'Use five fields: minute, hour, day of the month, month, day of the week');
    else if (!isTimeZone(timeZone)) issue('timeZone', 'This time zone is not known');
    else if (isTooOften(schedule, timeZone, browser ? MIN_BROWSER_SECONDS : MIN_PAGE_SECONDS)) issue('schedule', browser ? 'Leave at least 15 minutes between two times: it needs a browser' : 'Leave at least 5 minutes between two times: it is a page of others');
  } else if (browser && intervalSeconds < MIN_BROWSER_SECONDS) issue('intervalSeconds', 'Use at least 15 minutes: it needs a browser');
  if ((rule === 'CONTAINS' || rule === 'GONE') && !ruleText) issue('ruleText', 'Enter the text');
});
export type PageWatchForm = z.input<typeof PageWatchDTO>;
export type PageWatchInput = z.output<typeof PageWatchDTO>;

/** `learn`: looks three times, to find out what is different at every look. */
export const LookDTO = ReadingSchema.extend({ learn: z.boolean().default(false) });
export type LookInput = z.output<typeof LookDTO>;
export const LOOK_LINES = 500;
export const LookResultSchema = z.object({
  title: z.string(),
  url: z.string(),
  /** Why this cannot be watched, or null. */
  problem: z.object({ title: z.string(), detail: z.string() }).nullable(),
  isAllowed: z.boolean(),
  lines: z.array(z.string()),
  lineCount: z.number().int(),
  outline: FetchAnswerSchema.shape.page.unwrap().unwrap().shape.outline.unwrap(),
  feeds: z.array(z.object({ url: z.string(), title: z.string() })),
  /** For what differed between the looks. */
  patterns: z.array(z.string()),
  unstable: z.array(z.string()),
  /** Whether there is a browser here, and whether this page seems to need it. */
  hasBrowser: z.boolean(),
  needsBrowser: z.boolean(),
});
export type LookResult = z.infer<typeof LookResultSchema>;

export const ChangeParamsDTO = z.object({ changeId: z.uuid() });
export const ShotDTO = ChangeParamsDTO.extend({ side: z.enum(['before', 'after']) });
export const ListChangesDTO = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  show: z.enum(['ALL', 'UNREAD', 'KEPT']).default('ALL'),
  siteId: z.uuid().optional(),
  watchId: z.uuid().optional(),
});
export type ListChangesInput = z.output<typeof ListChangesDTO>;
export const MarkChangeDTO = z.object({ isRead: z.boolean().optional(), isKept: z.boolean().optional() });
export const ReadChangesDTO = z.object({ siteId: z.uuid().nullable().default(null) });
export const IgnoreDTO = z.object({ pattern: PatternSchema });
