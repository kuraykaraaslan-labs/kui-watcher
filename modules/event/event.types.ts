import { z } from 'zod';

/** What happened once, with a time. What lasts is an incident or a state. */
export const EventKindEnum = z.enum(['LOGIN', 'ROOT', 'RESTART']);
export type EventKind = z.infer<typeof EventKindEnum>;
/** `isNew`: nobody had come in like this before. */
export type EventRow = { eventId: string; at: string; kind: EventKind; text: string; isNew: boolean };
