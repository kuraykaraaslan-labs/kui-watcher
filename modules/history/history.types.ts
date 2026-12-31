import { z } from 'zod';

export const SpanKindEnum = z.enum(['UP', 'DOWN', 'UNKNOWN']);
export type SpanKind = z.infer<typeof SpanKindEnum>;
/** `until` null: it goes on. `plannedUntil`: what is down until then is maintenance and does not count. */
export type Span = { kind: SpanKind; since: Date; until: Date | null; plannedUntil: Date | null };
export type Sums = { upMs: number; downMs: number; plannedMs: number; unknownMs: number };

export const WINDOWS = [1, 7, 30, 90, 365] as const;
export type Speed = { medianMs: number | null; p95Ms: number | null };
/** `uptime`: from 0 to 1, null if nothing was measured. */
export type WindowRow = Sums & Speed & { days: number; uptime: number | null };
export type DayRow = Sums & Speed & { day: string; uptime: number | null };
export type History = { windows: WindowRow[]; days: DayRow[] };
