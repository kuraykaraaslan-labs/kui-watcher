import { z } from 'zod';
import { FetchAnswerSchema, FetchOrderSchema, ProbeAnswerSchema, ProbeOrderSchema } from '@/modules/fetcher/fetcher.types';

/** So long the panel keeps a question for work open. A new task is on its way within half a second. */
export const HOLD_SECONDS = 20;
/** Heard from longer ago than this, a place is away and is not waited for. Two calls may be missed. */
export const AWAY_SECONDS = 60;
export const MOST_TASKS = 10;

/** What a place is asked to do. It decides nothing: it gives back what it saw. */
export const TaskSchema = z.object({
  taskId: z.uuid(),
  work: z.discriminatedUnion('kind', [z.object({ kind: z.literal('FETCH'), order: FetchOrderSchema }), z.object({ kind: z.literal('PROBE'), order: ProbeOrderSchema })]),
});
export type Task = z.input<typeof TaskSchema>;
/** `isWell`: whether the watcher itself works. The place tells the owner if it does not. */
export const WorkSchema = z.object({ tasks: z.array(TaskSchema), isWell: z.boolean() });

export const AskDTO = z.object({
  version: z.string().max(60),
  /** Whether it could write to the owner if the watcher were away. */
  canTell: z.boolean(),
  /** False after a failure: it wants to know at once whether all is well again. */
  canWait: z.boolean().default(true),
});
export const ResultDTO = z.object({
  taskId: z.uuid(),
  startedAt: z.iso.datetime(),
  /** The place itself has no network, so its failure says nothing. */
  isAlone: z.boolean(),
  seen: z.discriminatedUnion('kind', [z.object({ kind: z.literal('FETCH'), answer: FetchAnswerSchema }), z.object({ kind: z.literal('PROBE'), answer: ProbeAnswerSchema })]),
});
export type Result = z.input<typeof ResultDTO>;

export const PlaceDTO = z.object({ name: z.string().trim().min(1, 'Enter a name').max(60) });
export const PlaceParamsDTO = z.object({ placeId: z.uuid() });

export type PlaceRow = { placeId: string; name: string; seenAt: string | null; isAway: boolean; canTell: boolean; version: string | null };
/** How a watch looks from there, over the last day. */
export type PlaceView = { placeId: string; name: string; isAway: boolean; lastAt: string | null; lastResult: string | null; lastDetail: string | null; medianMs: number | null; checks: number; failures: number };
