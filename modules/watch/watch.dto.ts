import { z } from 'zod';
import { FetchMethodEnum } from '@/modules/fetcher/fetcher.types';
import { statusRanges } from './watch.decide';
import { SampleSchema } from './watch.types';
import { isSchedule, isTimeZone, MAX_INTERVAL_SECONDS, MIN_INTERVAL_SECONDS, tidySchedule } from './watch.rhythm';

export const DEFAULT_INTERVAL_SECONDS = 60;
export const DEFAULT_SLOW_MS = 3_000;

/** "example.com" is taken as https. Anything behind "#" never reaches a server, so it is left out. */
export function tidyUrl(text: string): string | null {
  const tidy = text.trim();
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(tidy) ? tidy : `https://${tidy}`);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname || /[,;]/.test(url.hostname) || url.href.length > 2_000) return null;
  url.hash = '';
  return url.href;
}

export const UrlSchema = z.string().max(2_000, 'Use at most 2000 characters').transform((text, context) => {
  const url = tidyUrl(text);
  if (url) return url;
  context.addIssue({ code: 'custom', message: text.trim() ? `"${text.trim().slice(0, 80)}" is not an address with http or https` : 'Enter an address' });
  return z.NEVER;
});

export const RhythmSchema = z.object({
  rhythm: z.enum(['INTERVAL', 'TIMES']).default('INTERVAL'),
  intervalSeconds: z.coerce.number<number | string>().int().min(MIN_INTERVAL_SECONDS, `Use at least ${MIN_INTERVAL_SECONDS} seconds`).max(MAX_INTERVAL_SECONDS, 'Use at most 30 days').default(DEFAULT_INTERVAL_SECONDS),
  schedule: z.string().max(200).transform(tidySchedule).default('0 9 * * 1-5'),
  timeZone: z.string().max(60).default('UTC'),
});

/** Set by the connection itself; another value would break the request. */
const OWN_HEADERS = ['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding', 'expect', 'upgrade', 'te', 'trailer', 'keep-alive'];
const HeaderSchema = z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/, 'Use letters, digits and "-"').refine((name) => !OWN_HEADERS.includes(name.toLowerCase()), 'This header is set by itself'),
  /** Null keeps the stored value, which the panel never gets to see. */
  value: z.string().max(4_000).regex(/^[\t\x20-\x7e\xa0-\xff]*$/, 'Use a single line without special letters').nullable(),
});

export const WatchSettingsDTO = RhythmSchema.extend({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  url: UrlSchema,
  method: FetchMethodEnum.default('GET'),
  followRedirects: z.boolean().default(true),
  expectedStatus: z.string().trim().max(200).refine((text) => statusRanges(text) !== null, 'Use a list like 200-299, 401').default('200-299'),
  mustContain: z.string().max(1_000).default(''),
  mustNotContain: z.string().max(1_000).default(''),
  slowMs: z.union([z.literal('').transform(() => null), z.null(), z.coerce.number<number | string>().int().min(50, 'Use at least 50 milliseconds').max(20_000, 'Use at most 20000 milliseconds')]).default(DEFAULT_SLOW_MS),
  headers: z.array(HeaderSchema).max(20).refine((list) => new Set(list.map(({ name }) => name.toLowerCase())).size === list.length, 'Each header can be there once').default([]),
  dependsOnId: z.uuid().nullable().default(null),
  channelIds: z.array(z.uuid()).max(100).nullable().default(null),
  /** Left out: the stored one stays, unless the address changes. */
  sample: SampleSchema.nullable().optional(),
}).superRefine(({ rhythm, schedule, timeZone, method, mustContain, mustNotContain }, context) => {
  const issue = (path: string, message: string): void => context.addIssue({ code: 'custom', path: [path], message });
  if (rhythm === 'TIMES' && !isSchedule(schedule)) issue('schedule', 'Use five fields: minute, hour, day of the month, month, day of the week');
  if (rhythm === 'TIMES' && !isTimeZone(timeZone)) issue('timeZone', 'This time zone is not known');
  if (method === 'HEAD' && mustContain) issue('mustContain', 'An answer to HEAD has no text');
  if (method === 'HEAD' && mustNotContain) issue('mustNotContain', 'An answer to HEAD has no text');
});
export type WatchSettingsForm = z.input<typeof WatchSettingsDTO>;
export type WatchSettingsInput = z.output<typeof WatchSettingsDTO>;

export const WatchParamsDTO = z.object({ watchId: z.uuid() });
export const PauseWatchDTO = z.object({ isPaused: z.boolean() });
/** With `watchId` the stored headers of that watch can be used. */
export const TryWatchDTO = z.object({ watchId: z.uuid().nullable().default(null), settings: WatchSettingsDTO });
export const ListChecksDTO = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});
export type ListChecksInput = z.infer<typeof ListChecksDTO>;
