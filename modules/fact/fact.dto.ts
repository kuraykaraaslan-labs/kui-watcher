import { z } from 'zod';
import { RecordTypeEnum } from '@/modules/fetcher/fetcher.types';
import { lines } from '@/modules/page/page.dto';
import { RhythmSchema } from '@/modules/watch/watch.dto';
import { isSchedule, isTimeZone, nextTime } from '@/modules/watch/watch.rhythm';
import { BeatEventEnum, FactKindEnum, type FactKind } from './fact.types';

/** How often at most, and how often if nobody says otherwise. The registries belong to others. */
export const FACT_SECONDS: Record<FactKind, { least: number; usual: number }> = {
  CERTIFICATE: { least: 300, usual: 21_600 }, DOMAIN: { least: 21_600, usual: 86_400 }, DNS: { least: 60, usual: 3_600 }, TCP: { least: 30, usual: 60 }, MAIL: { least: 3_600, usual: 21_600 }, HEARTBEAT: { least: 60, usual: 86_400 },
};
const HOST = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)*[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?$/;

/** "https://Example.com/x" and "example.com." are both understood as example.com; an address of digits stays one. */
export function tidyHost(text: string): string | null {
  const plain = text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  // The browser and Node write names with other letters as xn--...
  const host = /^\[?[0-9a-f:]+\]?$/i.test(plain) && plain.includes(':') ? plain.replace(/^\[|\]$/g, '') : URL.parse(`http://${plain.replaceAll('_', 'xx-underscore-xx')}`)?.hostname.replaceAll('xx-underscore-xx', '_') ?? '';
  return host && (HOST.test(host) || host.includes(':')) ? host : null;
}

const Asked = z.object({
  watchKind: FactKindEnum,
  host: z.string().max(300).default(''),
  port: z.coerce.number<number | string>().int('Use a whole number').min(1, 'Use 1 to 65535').max(65_535, 'Use 1 to 65535').default(443),
  greeting: z.string().trim().max(200).default(''),
  recordType: RecordTypeEnum.default('A'),
  expected: lines(50, 2_000).default([]),
  selectors: z.string().max(500).default('').transform((text) => [...new Set(text.toLowerCase().split(/[\s,]+/).filter(Boolean))].slice(0, 10)),
  isExact: z.boolean().default(false),
  graceSeconds: z.coerce.number<number | string>().int().min(60, 'Use at least a minute').max(7 * 86_400, 'Use at most 7 days').default(1_800),
});
type Context = { addIssue: (issue: { code: 'custom'; path: string[]; message: string }) => void };
function check({ watchKind, host, expected, selectors }: z.output<typeof Asked>, context: Context): void {
  const tidy = tidyHost(host);
  if (watchKind === 'HEARTBEAT') return;
  if (!tidy || ((watchKind === 'DOMAIN' || watchKind === 'MAIL') && !tidy.includes('.'))) context.addIssue({ code: 'custom', path: ['host'], message: host.trim() ? 'This is not the name of a server' : 'Enter a name' });
  if (watchKind !== 'MAIL') return;
  if (expected.some((address) => !z.ipv4().safeParse(address).success)) context.addIssue({ code: 'custom', path: ['expected'], message: 'Use one IPv4 address per line' });
  if (selectors.some((name) => !/^[a-z0-9_]([a-z0-9._-]{0,61}[a-z0-9])?$/.test(name))) context.addIssue({ code: 'custom', path: ['selectors'], message: 'Use the names before "._domainkey"' });
}
export const TryFactDTO = Asked.superRefine(check);
export type TryFactInput = z.output<typeof TryFactDTO>;

export const FactWatchDTO = Asked.extend({
  ...RhythmSchema.shape,
  intervalSeconds: z.coerce.number<number | string>().int().min(30).max(366 * 86_400, 'Use at most a year').default(3_600),
  name: z.string().trim().min(1, 'Enter a name').max(100),
  siteName: z.string().trim().max(200).default(''),
  dependsOnId: z.uuid().nullable().default(null),
  channelIds: z.array(z.uuid()).max(100).nullable().default(null),
}).superRefine((input, context) => {
  check(input, context);
  const issue = (field: string, message: string): void => context.addIssue({ code: 'custom', path: [field], message });
  const { least } = FACT_SECONDS[input.watchKind];
  if (input.watchKind === 'HEARTBEAT' && !input.siteName) issue('siteName', 'Enter the site that the job belongs to');
  if (input.rhythm === 'INTERVAL') { if (input.intervalSeconds < least) issue('intervalSeconds', `Use at least ${least < 60 ? `${least} seconds` : least < 3_600 ? `${least / 60} minutes` : `${least / 3_600} hours`}`); return; }
  if (!isSchedule(input.schedule)) issue('schedule', 'Use five fields: minute, hour, day of the month, month, day of the week');
  else if (!isTimeZone(input.timeZone)) issue('timeZone', 'This time zone is not known');
  else if (input.watchKind === 'DOMAIN') {
    const first = nextTime(input.schedule, input.timeZone, new Date());
    if (nextTime(input.schedule, input.timeZone, first).getTime() - first.getTime() < least * 1000) issue('schedule', 'Leave at least 6 hours between two times: the registry belongs to others');
  }
});
export type FactWatchForm = z.input<typeof FactWatchDTO>;
export type FactWatchInput = z.output<typeof FactWatchDTO>;

export const BeatDTO = z.object({ secret: z.string().regex(/^[\w-]{43}$/), event: BeatEventEnum.default('done') });
export type FactTryResult = { problem: { title: string; detail: string } | null; shown: string[]; ms: number | null };
