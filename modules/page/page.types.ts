import { z } from 'zod';
import { BrowserSettingsSchema } from '@/modules/browser/browser.types';
import { ReadOrderSchema } from '@/modules/fetcher/fetcher.types';

/** ANY: every change. ADDED: only if there is new text. CONTAINS, GONE: when a text appears or goes away. WORDS: at least so many words. */
export const PageRuleEnum = z.enum(['ANY', 'ADDED', 'CONTAINS', 'GONE', 'WORDS']);
export type PageRule = z.infer<typeof PageRuleEnum>;
export const PageTellEnum = z.enum(['NOW', 'DAILY', 'WEEKLY']);
export type PageTell = z.infer<typeof PageTellEnum>;

/** What is wanted of a page. Kept as JSON beside the watch. */
export const PageSettingsSchema = z.object({
  parts: ReadOrderSchema.shape.parts,
  leaveOut: ReadOrderSchema.shape.leaveOut,
  /** Regular expressions: what fits to them is taken out of each line. */
  ignore: z.array(z.string()),
  rule: PageRuleEnum,
  /** For CONTAINS and GONE. */
  ruleText: z.string(),
  /** For WORDS. */
  ruleWords: z.number().int(),
  tell: PageTellEnum,
  respectRobots: z.boolean(),
  /** Opened in a browser, because only its scripts fill it. */
  browser: BrowserSettingsSchema.nullable().default(null),
});
export type PageSettings = z.infer<typeof PageSettingsSchema>;

/** What the worker knows from the looks before. */
export const PageMemorySchema = z.object({
  /** The text that a new one is compared with. */
  baseId: z.uuid().nullable().default(null),
  /** One that was different, and is not believed yet. */
  pendingId: z.uuid().nullable().default(null),
  looks: z.number().int().default(0),
  /** Of the last text that was settled, also if the rule did not care for it. */
  settledHash: z.string().nullable().default(null),
  etag: z.string().nullable().default(null),
  lastModified: z.string().nullable().default(null),
  /** Of the exact kinds: the value or version that was told or seen last, and one that is not believed yet. */
  text: z.string().nullable().default(null),
  number: z.number().nullable().default(null),
  isOver: z.boolean().default(false),
  pending: z.string().nullable().default(null),
  /** Of the part that is compared as a picture: how it looked, the last one first. */
  prints: z.array(z.object({ id: z.string(), print: z.string() })).default([]),
});
export type PageMemory = z.infer<typeof PageMemorySchema>;

/** Strangers wrote these texts: show them as text only. */
export const SafePageChangeSchema = z.object({
  changeId: z.uuid(),
  watchId: z.uuid(),
  foundAt: z.date(),
  addedWords: z.number().int(),
  removedWords: z.number().int(),
  addedText: z.string(),
  removedText: z.string(),
  /** Of the exact kinds: what happened, in a few words. */
  summary: z.string().nullable(),
  isRead: z.boolean(),
  isKept: z.boolean(),
});
export type SafePageChange = z.infer<typeof SafePageChangeSchema>;
type Of = { site: { siteId: string; name: string }; watch: { name: string; url: string; watchKind: string } };
export type PageChangeRow = Omit<SafePageChange, 'foundAt'> & { foundAt: string } & Of;

export type ChangeRow =
  | { kind: 'SAME'; lines: string[]; hidden: number }
  /** `ignore`: the pattern for "ignore this from now on". */
  | { kind: 'CHANGED' | 'ADDED' | 'REMOVED'; pieces: { kind: 'SAME' | 'ADDED' | 'REMOVED'; text: string }[]; ignore: string | null };
/** `rows` is null when the old texts are not kept any more. */
/** `shots`: whether there is a picture of the page from before and after. */
export type PageChangeDetails = PageChangeRow & { rows: ChangeRow[] | null; isCut: boolean; shots: { before: boolean; after: boolean } };
