import { z } from 'zod';
import { WatchKindEnum } from '@/modules/watch/watch.types';
import { NotesFields, SiteNameSchema, TagsSchema } from '@/modules/site/site.dto';

export const FILE_VERSION = 1;
const MOST_WATCHES = 5_000;

/** Only `yes` counts, and only for a person. */
export const ExportDTO = z.object({ secrets: z.enum(['yes', 'no']).default('no') });

/** All watches as one file. The ids only connect the lines of the file with each other. */
export const TransferSchema = z.object({
  kind: z.literal('kui-watcher', 'This is not a file of kui-watcher'),
  version: z.literal(FILE_VERSION, 'This file is of another version'),
  exportedAt: z.iso.datetime(),
  sites: z.array(z.object({ name: SiteNameSchema, tags: TagsSchema, steps: NotesFields.steps.default(''), notes: NotesFields.notes.default('') })).max(MOST_WATCHES),
  watches: z.array(z.object({
    id: z.string().min(1).max(100),
    site: SiteNameSchema,
    /** Watches of our own servers belong to an agent and are not in the file. */
    watchKind: WatchKindEnum.exclude(['HOST']),
    /** To recognise one that is there already. */
    url: z.string().max(4_000),
    isPaused: z.boolean().default(false),
    dependsOn: z.string().max(100).nullable().default(null),
    /** By their names. Null: those whose tags fit. */
    channels: z.array(z.string().max(200)).max(100).nullable().default(null),
    /** What is entered in the form of this kind, and checked in the same way. */
    settings: z.record(z.string(), z.unknown()),
    /** The last part of the address that a job calls. Only in a file with secrets. */
    beatSecret: z.string().regex(/^[\w-]{43}$/).nullable().default(null),
  })).max(MOST_WATCHES).refine((watches) => new Set(watches.map(({ id }) => id)).size === watches.length, 'Two watches have the same id'),
});
export type TransferFile = z.output<typeof TransferSchema>;
export type TransferWatch = TransferFile['watches'][number];

/** What still needs a person. The names are "site, watch". */
export type ImportResult = { added: number; skipped: string[]; needHeaders: { title: string; headers: string[] }[]; newJobs: string[]; missingChannels: string[] };
