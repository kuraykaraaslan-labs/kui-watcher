import { createHash } from 'node:crypto';
import { following, type Rhythm } from './watch.rhythm';

/** The most that checks are moved apart, so that a hundred sites added together do not all start in the same second. */
const MAX_SHIFT_MS = 30_000;

/** Always the same for one watch. */
export function shiftOf(watchId: string, { intervalSeconds }: Rhythm): number {
  const room = intervalSeconds ? Math.min(MAX_SHIFT_MS, intervalSeconds * 500) : MAX_SHIFT_MS;
  return createHash('sha256').update(watchId).digest().readUInt32BE() % room;
}

/** The first regular time of a watch that is checked now, because it is new, changed or goes on after a pause. */
export function firstRegular(rhythm: Rhythm, watchId: string, now: Date): Date {
  const shift = shiftOf(watchId, rhythm);
  return rhythm.intervalSeconds ? new Date(now.getTime() + rhythm.intervalSeconds * 1000 - shift) : following(rhythm, shift, now, now);
}

/** The regular time after `now`, counted from the one before. */
export function nextRegular(rhythm: Rhythm, watchId: string, plannedAt: Date, now: Date): Date {
  return plannedAt > now ? plannedAt : following(rhythm, shiftOf(watchId, rhythm), plannedAt, now);
}
