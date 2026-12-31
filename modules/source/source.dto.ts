import { z } from 'zod';
import { stepsOf } from '@/modules/fetcher/fetcher.path';
import { DEFAULT_PAGE_SECONDS, isTooOften, lines, MIN_PAGE_SECONDS } from '@/modules/page/page.dto';
import { PageTellEnum } from '@/modules/page/page.types';
import { RhythmSchema, tidyUrl } from '@/modules/watch/watch.dto';
import { isSchedule, isTimeZone } from '@/modules/watch/watch.rhythm';
import { AlarmEnum, DecimalEnum, LevelEnum, RegistryEnum, SourceKindEnum } from './source.types';

/** "https://github.com/owner/name" or "owner/name"; "npm install @scope/name" is not understood, "@scope/name" is. */
export function tidyProject(text: string, isNpm: boolean): string | null {
  const tidy = text.trim().replace(isNpm ? /^https?:\/\/(www\.)?npmjs\.com\/package\// : /^https?:\/\/(www\.)?github\.com\//, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (isNpm) return /^(@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i.test(tidy) && tidy.length <= 214 ? tidy : null;
  const [owner, name] = tidy.replace(/\.git$/, '').split('/');
  return owner && name && /^[\w.-]{1,100}$/.test(owner) && /^[\w.-]{1,100}$/.test(name) ? `${owner}/${name}` : null;
}

const Asked = z.object({
  watchKind: SourceKindEnum,
  /** Not for RELEASE, which names a project. */
  url: z.string().max(2_000, 'Use at most 2000 characters').default(''),
  project: z.string().max(300).default(''),
  registry: RegistryEnum.default('GITHUB'),
  respectRobots: z.boolean().default(true),
  only: lines(50, 200).default([]),
  without: lines(50, 200).default([]),
  path: z.string().trim().max(500).refine((path) => stepsOf(path) !== null, 'Use a path like data.items[0].price').default(''),
  selector: z.string().trim().max(500).default(''),
  decimal: DecimalEnum.default('AUTO'),
  alarm: AlarmEnum.default('ANY'),
  limit: z.union([z.literal('').transform(() => null), z.null(), z.coerce.number<number | string>()]).default(null),
  level: LevelEnum.default('PATCH'),
  hasPreReleases: z.boolean().default(false),
});
type Context = { addIssue: (issue: { code: 'custom'; path: string[]; message: string }) => void };

function check({ watchKind, url, project, registry, path, selector, alarm, limit }: z.output<typeof Asked>, context: Context): void {
  const issue = (field: string, message: string): void => context.addIssue({ code: 'custom', path: [field], message });
  if (watchKind === 'RELEASE') {
    if (!tidyProject(project, registry === 'NPM')) issue('project', registry === 'NPM' ? 'Enter the name of a package' : 'Enter it as owner/name');
    return;
  }
  if (!tidyUrl(url)) issue('url', url.trim() ? 'This is not an address with http or https' : 'Enter an address');
  if (watchKind !== 'VALUE') return;
  if (Boolean(path) === Boolean(selector)) issue('path', 'Enter a path for JSON, or a selector for a page, but not both');
  if (alarm !== 'ANY' && limit === null) issue('limit', 'Enter a number');
  if (alarm === 'PERCENT' && limit !== null && limit <= 0) issue('limit', 'Use more than 0');
}

export const LookSourceDTO = Asked.superRefine(check);
export type LookSourceInput = z.output<typeof LookSourceDTO>;

export const SourceWatchDTO = Asked.extend({
  ...RhythmSchema.shape,
  intervalSeconds: z.coerce.number<number | string>().int().min(MIN_PAGE_SECONDS, 'Use at least 5 minutes: it belongs to others').max(30 * 86_400, 'Use at most 30 days').default(DEFAULT_PAGE_SECONDS),
  name: z.string().trim().min(1, 'Enter a name').max(100),
  /** Of the site that it belongs to; a new one is made if there is none. Only when it is added. */
  siteName: z.string().trim().max(200).default(''),
  tell: PageTellEnum.default('NOW'),
  channelIds: z.array(z.uuid()).max(100).nullable().default(null),
}).superRefine((input, context) => {
  check(input, context);
  if (input.rhythm !== 'TIMES') return;
  const issue = (field: string, message: string): void => context.addIssue({ code: 'custom', path: [field], message });
  if (!isSchedule(input.schedule)) issue('schedule', 'Use five fields: minute, hour, day of the month, month, day of the week');
  else if (!isTimeZone(input.timeZone)) issue('timeZone', 'This time zone is not known');
  else if (isTooOften(input.schedule, input.timeZone)) issue('schedule', 'Leave at least 5 minutes between two times: it belongs to others');
});
export type SourceWatchForm = z.input<typeof SourceWatchDTO>;
export type SourceWatchInput = z.output<typeof SourceWatchDTO>;

export type SourceLookResult = {
  problem: { title: string; detail: string } | null;
  isAllowed: boolean;
  title: string;
  /** What is there now, in a few lines. Text of strangers. */
  lines: string[];
  /** How many there are, and how many of them the filter lets through. */
  total: number | null;
  wanted: number | null;
  number: number | null;
};
