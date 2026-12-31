import { z } from 'zod';
import { PageTellEnum } from '@/modules/page/page.types';

/** Kinds that give exact answers, where the text of a page would only be guessed at. */
export const SourceKindEnum = z.enum(['FEED', 'SITEMAP', 'VALUE', 'FILE', 'RELEASE']);
export type SourceKind = z.infer<typeof SourceKindEnum>;

/** BELOW, ABOVE: once when the limit is crossed. PERCENT: since the value that was told last. */
export const AlarmEnum = z.enum(['ANY', 'BELOW', 'ABOVE', 'PERCENT']);
export type Alarm = z.infer<typeof AlarmEnum>;
export const RegistryEnum = z.enum(['GITHUB', 'GITHUB_TAGS', 'NPM']);
export type Registry = z.infer<typeof RegistryEnum>;
export const LevelEnum = z.enum(['PATCH', 'MINOR', 'MAJOR']);
export type Level = z.infer<typeof LevelEnum>;
/** What separates the decimals: "1.299" can be one or a thousand. */
export const DecimalEnum = z.enum(['AUTO', 'COMMA', 'POINT']);
export type Decimal = z.infer<typeof DecimalEnum>;

/** Flat, because one form fills it; each kind reads its own fields. */
export const SourceSettingsSchema = z.object({
  tell: PageTellEnum,
  respectRobots: z.boolean(),
  /** FEED: words. SITEMAP: parts of the path. */
  only: z.array(z.string()),
  without: z.array(z.string()),
  /** VALUE: a place in JSON, or a part of a page. */
  path: z.string(),
  selector: z.string(),
  alarm: AlarmEnum,
  limit: z.number().nullable(),
  decimal: DecimalEnum,
  registry: RegistryEnum,
  project: z.string(),
  level: LevelEnum,
  hasPreReleases: z.boolean(),
});
export type SourceSettings = z.infer<typeof SourceSettingsSchema>;

export const SOURCE_NAMES: Record<SourceKind, string> = { FEED: 'Feed', SITEMAP: 'Sitemap', VALUE: 'Value', FILE: 'File', RELEASE: 'Versions' };
export type ValuePoint = { at: string; value: number };
