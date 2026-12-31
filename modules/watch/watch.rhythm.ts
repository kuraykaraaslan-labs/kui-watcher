import { parseExpression } from 'cron-parser';

/** Either an interval or times, never both. Also used in the browser. */
export type Rhythm = { intervalSeconds: number | null; schedule: string | null; timeZone: string | null };

export const MIN_INTERVAL_SECONDS = 30;
export const MAX_INTERVAL_SECONDS = 30 * 86_400;

const FIELD = String.raw`[0-9A-Za-z*,/-]+`;
const FIVE_FIELDS = new RegExp(`^${FIELD}( ${FIELD}){4}$`);

/** The first time after `after` that the schedule means, on the clock of the time zone. Throws if it can never come. */
export function nextTime(schedule: string, timeZone: string, after: Date): Date {
  return parseExpression(schedule, { currentDate: after, tz: timeZone }).next().toDate();
}

/** Counted from the planned time and not from the end of a check, so a watch does not drift; times that have passed are left out. */
export function following({ intervalSeconds, schedule, timeZone }: Rhythm, shiftMs: number, plannedAt: Date, now: Date): Date {
  if (intervalSeconds) {
    const step = intervalSeconds * 1000;
    const passed = Math.max(0, Math.floor((now.getTime() - plannedAt.getTime()) / step));
    return new Date(plannedAt.getTime() + (passed + 1) * step);
  }
  return new Date(nextTime(schedule ?? '', timeZone ?? 'UTC', new Date(now.getTime() - shiftMs)).getTime() + shiftMs);
}

/** Runs of spaces become one, so that equal schedules look equal. */
export const tidySchedule = (text: string): string => text.trim().split(/\s+/).join(' ');

export function isSchedule(schedule: string): boolean {
  // The library also takes seconds and names like @daily, which other cron programs read differently or not at all.
  if (!FIVE_FIELDS.test(schedule)) return false;
  try {
    nextTime(schedule, 'UTC', new Date());
    return true;
  } catch {
    return false;
  }
}

export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone });
    return /^[A-Za-z]/.test(timeZone);
  } catch {
    return false;
  }
}

const UNITS = [[86_400, 'day'], [3_600, 'hour'], [60, 'minute'], [1, 'second']] as const;

export function rhythmText({ intervalSeconds, schedule, timeZone }: Rhythm): string {
  if (!intervalSeconds) return `${schedule} (${timeZone})`;
  const [size, name] = UNITS.find(([seconds]) => intervalSeconds % seconds === 0)!;
  const count = intervalSeconds / size;
  return count === 1 ? `Every ${name}` : `Every ${count} ${name}s`;
}
