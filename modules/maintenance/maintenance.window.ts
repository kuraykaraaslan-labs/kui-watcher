import { nextTime } from '@/modules/watch/watch.rhythm';

export type Window = { startsAt: Date | null; endsAt: Date | null; schedule: string | null; timeZone: string | null; minutes: number | null };

/** The end of the maintenance that is going on now, or null. */
export function windowUntil({ startsAt, endsAt, schedule, timeZone, minutes }: Window, now: Date): Date | null {
  if (startsAt && endsAt) return startsAt <= now && now < endsAt ? endsAt : null;
  if (!schedule || !timeZone || !minutes) return null;
  const length = minutes * 60_000;
  let until: Date | null = null;
  // Every beginning that is not longer ago than one length; the last of them counts if they overlap.
  for (let start = nextTime(schedule, timeZone, new Date(now.getTime() - length)); start <= now; start = nextTime(schedule, timeZone, start)) until = new Date(start.getTime() + length);
  return until && until > now ? until : null;
}

export const concerns = (wanted: string[], tags: string[]): boolean => wanted.length === 0 || wanted.some((tag) => tags.includes(tag));
