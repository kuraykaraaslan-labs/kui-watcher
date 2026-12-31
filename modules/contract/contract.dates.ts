const DAY_MS = 86_400_000;

/** Days are text like "2027-02-28", without a clock. */
export const dayOf = (now: Date, timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The 31st becomes the last day of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + months, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(date, last.getUTCDate()))).toISOString().slice(0, 10);
}

/** The first end that is not over. Counted from the one that was entered, so that a short month does not shift the later ones. */
export function nextEnd(endsAt: string, everyMonths: number, today: string): string {
  let end = endsAt;
  for (let times = 1; end < today; times++) end = addMonths(endsAt, times * everyMonths);
  return end;
}

const inDays = (days: number): string => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 ? `in ${days} days` : days === -1 ? 'yesterday' : `${-days} days ago`);
/** "renews in 12 days", "ended 3 days ago". */
export const endingOf = ({ isRenewed, daysLeft }: { isRenewed: boolean; daysLeft: number | null }): string => (daysLeft === null ? '' : `${isRenewed ? 'renews' : daysLeft < 0 ? 'ended' : 'ends'} ${inDays(daysLeft)}`);
