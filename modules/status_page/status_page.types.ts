import { z } from 'zod';

export const StatusPageDTO = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(80),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Small letters, digits and hyphens').max(60),
  isPublished: z.boolean().default(false),
  showsAddresses: z.boolean().default(false),
  showsCauses: z.boolean().default(false),
  items: z.array(z.object({ watchId: z.uuid(), label: z.string().trim().min(1, 'Enter a name for the page').max(80) })).min(1, 'Choose at least one').max(100)
    .refine((items) => new Set(items.map(({ watchId }) => watchId)).size === items.length, 'Each only once'),
});
export type StatusPageForm = z.input<typeof StatusPageDTO>;
export type StatusPageInput = z.output<typeof StatusPageDTO>;
export const StatusPageParamsDTO = z.object({ statusPageId: z.uuid() });
/** The name is the one on the page, so a badge stays right when the order there changes. */
export const BadgeParamsDTO = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,60}$/), label: z.string().min(1).max(80) });
export type StatusPageRow = StatusPageInput & { statusPageId: string };

/** All that ever leaves for a stranger. Whoever adds a field here publishes it. */
export type PublicState = 'UP' | 'DOWN' | 'MAINTENANCE' | 'UNKNOWN';
export type PublicItem = { label: string; state: PublicState; uptime: string; address: string | null; days: { day: string; state: PublicState; uptime: string }[] };
export type PublicIncident = { labels: string[]; since: string; until: string | null; causes: string[] };
export type PublicPage = { title: string; items: PublicItem[]; incidents: PublicIncident[]; maintenances: { labels: string[]; from: string | null; until: string }[]; madeAt: string };
