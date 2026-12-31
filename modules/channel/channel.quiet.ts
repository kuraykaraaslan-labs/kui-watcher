type Quiet = { quietFrom: string | null; quietTo: string | null; timeZone: string };
const DAY = 1_440;
const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function clockIn(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const read = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return read('hour') * 60 + read('minute');
}

/** When the quiet hours that hold now are over, or null if there are none now. They may go over midnight. */
export function quietUntil({ quietFrom, quietTo, timeZone }: Quiet, now: Date): Date | null {
  if (!quietFrom || !quietTo || quietFrom === quietTo) return null;
  const [from, to, clock] = [minutesOf(quietFrom), minutesOf(quietTo), clockIn(timeZone, now)];
  const isQuiet = from < to ? clock >= from && clock < to : clock >= from || clock < to;
  if (!isQuiet) return null;
  const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const end = new Date(minute.getTime() + ((to - clock + DAY) % DAY) * 60_000);
  // The clocks may change in this night; then the end is up to an hour off, and is put right here.
  const off = ((clockIn(timeZone, end) - to + DAY + DAY / 2) % DAY) - DAY / 2;
  return new Date(end.getTime() - off * 60_000);
}
