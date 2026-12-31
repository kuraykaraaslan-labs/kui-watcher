import { z } from 'zod';
import { RhythmSchema, tidyUrl } from '@/modules/watch/watch.dto';
import { isSchedule, isTimeZone } from '@/modules/watch/watch.rhythm';

export const MAX_ADDRESSES = 200;

export const TagsSchema = z.array(z.string().trim().min(1).max(40, 'A tag can have 40 letters')).max(20, 'Use at most 20 tags').transform((tags) => [...new Set(tags)]).default([]);

export const SiteNameSchema = z.string().trim().min(1, 'Enter a name').max(200, 'A name can have 200 letters');

/** One site per line: the address and, if wanted, a name after it. */
export const AddSitesDTO = RhythmSchema.extend({
  addresses: z.string().max(100_000).transform((text, context) => {
    const sites = new Map<string, { url: string; name: string | null }>();
    const wrong: string[] = [];
    for (const line of text.split('\n').map((part) => part.trim()).filter(Boolean)) {
      const [address, name = ''] = line.split(/\s+(.*)/s) as [string, string?];
      const url = tidyUrl(address);
      if (!url || name.length > 200) wrong.push(line.slice(0, 60));
      else if (!sites.has(url)) sites.set(url, { url, name: name.trim() || null });
    }
    if (sites.size + wrong.length === 0) context.addIssue({ code: 'custom', message: 'Enter at least one address' });
    if (sites.size > MAX_ADDRESSES) context.addIssue({ code: 'custom', message: `Use at most ${MAX_ADDRESSES} addresses at once` });
    if (wrong.length > 0) context.addIssue({ code: 'custom', message: `Write one address with http or https per line, then its name. Not understood: ${wrong.slice(0, 5).join(' / ')}` });
    return [...sites.values()];
  }),
  tags: TagsSchema,
}).superRefine(({ rhythm, schedule, timeZone }, context) => {
  if (rhythm === 'TIMES' && !isSchedule(schedule)) context.addIssue({ code: 'custom', path: ['schedule'], message: 'Use five fields: minute, hour, day of the month, month, day of the week' });
  if (rhythm === 'TIMES' && !isTimeZone(timeZone)) context.addIssue({ code: 'custom', path: ['timeZone'], message: 'This time zone is not known' });
});
export type AddSitesForm = z.input<typeof AddSitesDTO>;
export type AddSitesInput = z.output<typeof AddSitesDTO>;

/** `steps` go out with a message, `notes` stay in the panel. */
export const NotesFields = { steps: z.string().trim().max(2_000, 'Use at most 2000 letters'), notes: z.string().trim().max(10_000, 'Use at most 10000 letters') };
/** What is missing stays as it is. */
export const SiteDTO = z.object({ name: SiteNameSchema, tags: TagsSchema, hostId: z.union([z.literal('').transform(() => null), z.null(), z.uuid()]).optional(), steps: NotesFields.steps.optional(), notes: NotesFields.notes.optional() });
export type SiteForm = z.input<typeof SiteDTO>;
export type SiteInput = z.output<typeof SiteDTO>;
export type SiteDetails = { siteId: string; name: string; tags: string[]; hostId: string | null; steps: string; notes: string };
export const SiteParamsDTO = z.object({ siteId: z.uuid() });
