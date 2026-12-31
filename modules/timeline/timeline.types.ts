import { z } from 'zod';

export const TimelineKindEnum = z.enum(['DOWN', 'UP', 'DEPLOYMENT', 'RESTART', 'LOGIN', 'ROOT', 'AGREED', 'PAGE']);
export type TimelineKind = z.infer<typeof TimelineKindEnum>;
/** What the owner can choose from; what belongs together is one choice. */
export const GROUPS: Record<string, { name: string; kinds: TimelineKind[] }> = {
  incidents: { name: 'Incidents', kinds: ['DOWN', 'UP'] }, deployments: { name: 'Deployments', kinds: ['DEPLOYMENT'] }, restarts: { name: 'Restarts', kinds: ['RESTART'] },
  logins: { name: 'Logins', kinds: ['LOGIN', 'ROOT'] }, rules: { name: 'Agreed changes', kinds: ['AGREED'] }, pages: { name: 'Pages', kinds: ['PAGE'] },
};
export const ListTimelineDTO = z.object({
  groups: z.string().max(200).default('').transform((text) => text.split(',').filter((name) => Object.hasOwn(GROUPS, name))),
  hostId: z.union([z.literal('').transform(() => null), z.uuid()]).nullable().default(null),
  /** Of the last line that is there already: its time and its id. */
  before: z.string().regex(/^\S+Z \S+ \S+$/).nullable().default(null),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListTimelineInput = z.output<typeof ListTimelineDTO>;

/** `place`: the site, the server or the project. `text` may hold words of strangers. */
export type TimelineRow = { id: string; at: string; kind: TimelineKind; place: string; text: string; href: string | null; isNew: boolean };
/** Beside an incident. `isNear`: on the same server, or the deployment of that project. */
export type AroundRow = TimelineRow & { isNear: boolean };
