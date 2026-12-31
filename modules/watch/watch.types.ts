import { z } from 'zod';
import { FactKindEnum, FactSettingsSchema } from '@/modules/fact/fact.types';
import { FetchFailureEnum, FetchMethodEnum } from '@/modules/fetcher/fetcher.types';
import { HealthSchema } from '@/modules/host/host.types';
import { PageSettingsSchema } from '@/modules/page/page.types';
import { SourceKindEnum, SourceSettingsSchema } from '@/modules/source/source.types';

export const WatchKindEnum = z.enum(['HTTP', 'PAGE', ...SourceKindEnum.options, ...FactKindEnum.options, 'HOST']);
export type WatchKind = z.infer<typeof WatchKindEnum>;
/** What others publish: it is read or not, but never "down", and what is new goes into the inbox. */
export const isPublished = (kind: string): boolean => kind === 'PAGE' || (SourceKindEnum.options as string[]).includes(kind);

/** SUSPECT: it failed, and is being asked again before anything is said. ONE_PLACE: it fails here, but works from another place. */
export const WatchStateEnum = z.enum(['NEW', 'UP', 'SLOW', 'SUSPECT', 'ONE_PLACE', 'DOWN']);
export type WatchState = z.infer<typeof WatchStateEnum>;

export const CheckResultEnum = z.enum(['OK', 'SLOW', 'FAILED', 'NOT_MEASURED']);
export type CheckResult = z.infer<typeof CheckResultEnum>;

export const CheckReasonEnum = z.enum([...FetchFailureEnum.options, 'STATUS', 'TEXT_MISSING', 'TEXT_PRESENT', 'WATCHER_AWAY', 'FETCHER_AWAY', 'NO_NETWORK',
  /** Only of pages: they could not be compared. */
  'BLOCKED', 'NEEDS_LOGIN', 'ALMOST_EMPTY', 'PART_MISSING', 'NOT_A_PAGE', 'ROBOTS', 'PATTERN',
  /** Only of facts. */
  'GREETING', 'RECORD', 'NAME_ENDED', 'NO_END', 'JOB_MISSING', 'JOB_FAILED', 'JOB_STUCK', 'NO_BEAT', 'MAIL', 'NO_ANSWER',
  /** Only of our own servers. */
  'SILENT', 'NO_REPORT', 'HOST', 'SERVICE', 'LIMIT', 'NOT_AGREED']);
export type CheckReason = z.infer<typeof CheckReasonEnum>;
/** Something is not well, but it is there. */
export const TROUBLES: ReadonlySet<CheckReason> = new Set<CheckReason>(['HOST', 'SERVICE', 'LIMIT', 'NOT_AGREED', 'MAIL']);

/** What makes an answer good. Kept as JSON, because each kind of watch has its own. */
export const HttpSettingsSchema = z.object({
  method: FetchMethodEnum,
  followRedirects: z.boolean(),
  /** Like "200-299, 401". */
  expectedStatus: z.string(),
  mustContain: z.string(),
  mustNotContain: z.string(),
  slowMs: z.number().int().nullable(),
});
export type HttpSettings = z.infer<typeof HttpSettingsSchema>;

export const SAMPLE_CHARS = 16_384;
/** An answer that the owner kept as an example of a good one. Written by strangers: show it as text only. */
export const SampleSchema = z.object({
  takenAt: z.iso.datetime(),
  url: z.string().max(4_000),
  status: z.number().int(),
  headers: z.record(z.string().max(200), z.string().max(500)).refine((headers) => Object.keys(headers).length <= 50),
  text: z.string().max(SAMPLE_CHARS),
  totalMs: z.number().int().nonnegative(),
});
export type Sample = z.infer<typeof SampleSchema>;

export const SafeWatchSchema = z.object({
  watchId: z.uuid(),
  siteId: z.uuid(),
  name: z.string(),
  watchKind: WatchKindEnum,
  url: z.string(),
  intervalSeconds: z.number().int().nullable(),
  schedule: z.string().nullable(),
  timeZone: z.string().nullable(),
  settings: HttpSettingsSchema,
  /** Only of PAGE. */
  page: PageSettingsSchema.nullable(),
  /** Only of the kinds with exact answers. */
  source: SourceSettingsSchema.nullable(),
  /** Only of the facts: a certificate, a name, a record, a port, a job. */
  fact: FactSettingsSchema.nullable(),
  /** Only of HOST: which server, and what of it. */
  health: HealthSchema.nullable(),
  /** When the certificate or the registration ends. */
  endsAt: z.date().nullable(),
  headerNames: z.array(z.string()),
  isPaused: z.boolean(),
  /** While that one is down, this one does not open an incident of its own. */
  dependsOnId: z.uuid().nullable(),
  /** Null: the channels whose tags fit. */
  channelIds: z.array(z.uuid()).nullable(),
  watchState: WatchStateEnum,
  stateSince: z.date(),
  /** False: the last check could not be made, so the state is the one from before. */
  isMeasured: z.boolean(),
  nextCheckAt: z.date().nullable(),
  lastCheckAt: z.date().nullable(),
  lastMs: z.number().int().nullable(),
  lastReason: CheckReasonEnum.nullable(),
  lastDetail: z.string().nullable(),
});
export type SafeWatch = z.infer<typeof SafeWatchSchema>;

type AsText<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };
export type WatchRow = AsText<SafeWatch>;
type WithSite = WatchRow & { site: { siteId: string; name: string; tags: string[] } };
/** The newest picture of its page. The time is also the version of it. */
export type PictureView = { takenAt: string | null; problem: string | null; /** Without the browser there are none. */ isPossible: boolean };
export type WatchDetails = WithSite & { sample: Sample | null; picture: PictureView | null };
/** One line of the list, with the last checks, the oldest first. */
export type WatchListRow = WithSite & { recent: { result: CheckResult; ms: number | null }[]; picture: PictureView | null };
