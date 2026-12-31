import type { Span, Sums } from './history.types';

export const DAY_MS = 86_400_000;
export const NOTHING: Sums = { upMs: 0, downMs: 0, plannedMs: 0, unknownMs: 0 };

/** How long it was what, between two moments. */
export function sumUp(spans: Span[], from: Date, to: Date): Sums {
  const sums = { ...NOTHING };
  for (const { kind, since, until, plannedUntil } of spans) {
    const [begin, end] = [Math.max(since.getTime(), from.getTime()), Math.min((until ?? to).getTime(), to.getTime())];
    if (end <= begin) continue;
    if (kind === 'UP') sums.upMs += end - begin;
    else if (kind === 'UNKNOWN') sums.unknownMs += end - begin;
    else {
      const planned = Math.min(Math.max((plannedUntil?.getTime() ?? 0) - begin, 0), end - begin);
      sums.plannedMs += planned;
      sums.downMs += end - begin - planned;
    }
  }
  return sums;
}
/** Time in state, not the share of good checks. Maintenance and what was not measured are left out. */
export const uptimeOf = ({ upMs, downMs }: Sums): number | null => (upMs + downMs === 0 ? null : upMs / (upMs + downMs));

/** Rounded down, so that "100%" is only said of what was never away. */
export function percent(uptime: number | null): string {
  if (uptime === null) return '–';
  if (uptime === 1) return '100%';
  const digits = uptime >= 0.99 ? 3 : 2;
  const parts = 10 ** digits;
  return `${(Math.floor(uptime * 100 * parts + 1e-6) / parts).toFixed(digits)}%`;
}

export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
export const startOfDay = (at: Date): Date => new Date(`${dayOf(at)}T00:00:00Z`);
export const lastDays = (count: number, now: Date): Date[] => Array.from({ length: count }, (_, index) => new Date(startOfDay(now).getTime() - (count - 1 - index) * DAY_MS));

/** For tables. A text that begins like a formula would be calculated by the program that opens the file. */
export function csv(rows: (string | number | null)[][]): string {
  const cell = (value: string | number | null): string => {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    // In many countries such a program divides the columns at ";", so a formula could also begin behind one.
    const text = value.replace(/(^|[;\t\r\n])(\s*)(?=[=+\-@\t\r])/g, "$1$2'");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}
