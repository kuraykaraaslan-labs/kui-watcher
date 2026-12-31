import type { Certificate, ProbeAnswer } from '@/modules/fetcher/fetcher.types';
import { FINE, failed } from '@/modules/page/page.decide';
import type { Verdict } from '@/modules/watch/watch.decide';
import { nextTime, type Rhythm } from '@/modules/watch/watch.rhythm';
import type { FactMemory, FactSettings } from './fact.types';

const DAY_MS = 86_400_000;
/** So many days before the end something is said. */
export const WARN_DAYS = [21, 7, 1] as const;

export type Ends = { at: Date; startsAt: Date | null };
export const endOf = (certificate: Certificate | null): Ends | null => certificate && { at: new Date(certificate.endsAt), startsAt: new Date(certificate.startsAt) };
export const daysLeft = (at: Date, now: Date): number => Math.floor((at.getTime() - now.getTime()) / DAY_MS);

/**
 * Which of the warnings is due, or null. Certificates of a few weeks are replaced shortly before their end on purpose, so for these
 * only the later warnings count: those within the last quarter of the whole time.
 */
export function warningOf({ at, startsAt }: Ends, now: Date): number | null {
  const left = (at.getTime() - now.getTime()) / DAY_MS;
  const whole = startsAt ? (at.getTime() - startsAt.getTime()) / DAY_MS : Infinity;
  if (left <= 0) return null;
  return WARN_DAYS.filter((days) => days <= whole / 4 && left <= days).at(-1) ?? null;
}

export function judgeTcp({ failure, greeting }: ProbeAnswer, settings: Pick<FactSettings, 'greeting'>): Verdict {
  if (failure) return failed(failure.reason, failure.detail);
  if (!settings.greeting || greeting?.startsWith(settings.greeting)) return FINE;
  return failed('GREETING', greeting ? `The server says "${greeting.slice(0, 200)}"` : 'The server says nothing');
}

const tidy = (record: string): string => record.trim().replace(/^"(.*)"$/, '$1').replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();
export function judgeRecords(records: string[], { expected, isExact, recordType }: Pick<FactSettings, 'expected' | 'isExact' | 'recordType'>): Verdict {
  const [there, wanted] = [records.map(tidy), expected.map(tidy)];
  const missing = expected.filter((_, index) => !there.includes(wanted[index]!));
  const extra = isExact ? records.filter((_, index) => !wanted.includes(there[index]!)) : [];
  const list = (items: string[]): string => items.map((item) => `"${item.slice(0, 200)}"`).join(', ');
  if (missing.length + extra.length === 0) return FINE;
  return failed('RECORD', [missing.length > 0 && `Missing: ${list(missing)}`, extra.length > 0 && `Not expected: ${list(extra)}`, missing.length > 0 && !isExact && `There: ${records.length > 0 ? list(records) : `no ${recordType} record`}`].filter(Boolean).join('. ').slice(0, 1_000));
}

/** The clock of another machine may be a little ahead: a job that calls so shortly before its time has done this one. */
const EARLY_MS = 60_000;
const at = (text: string | null): number | null => (text === null ? null : Date.parse(text));
/** How a job stands, and when to look again if it does not call. Null: it has never called, and need not have done so yet. */
export function judgeBeat(memory: FactMemory, rhythm: Rhythm, graceSeconds: number, now: Date): { verdict: Verdict | null; nextAt: Date } {
  const [since, startedAt, beatAt, failedAt] = [at(memory.since)!, at(memory.startedAt), at(memory.beatAt), at(memory.failedAt)];
  const grace = graceSeconds * 1000;
  const ended = Math.max(beatAt ?? 0, failedAt ?? 0);
  const last = Math.max(since, beatAt ?? 0);
  const deadline = (rhythm.intervalSeconds ? last + rhythm.intervalSeconds * 1000 : nextTime(rhythm.schedule!, rhythm.timeZone!, new Date(last + EARLY_MS)).getTime()) + grace;
  const isRunning = startedAt !== null && startedAt > ended && startedAt >= since;
  const stuckAt = isRunning ? startedAt + grace : null;
  // While something is wrong, only a call changes that.
  const later = new Date(now.getTime() + 3_600_000);
  if (failedAt !== null && failedAt >= last) return { verdict: failed('JOB_FAILED', 'The job said that it failed'), nextAt: later };
  if (stuckAt !== null && now.getTime() >= stuckAt) return { verdict: failed('JOB_STUCK', `It began at ${memory.startedAt!.slice(0, 16).replace('T', ' ')} UTC and did not say that it ended`), nextAt: later };
  // A job that has begun in time is not late yet. One that began too late is well again when it has ended.
  if (now.getTime() >= deadline && !(isRunning && startedAt < deadline)) return { verdict: failed('JOB_MISSING', beatAt === null ? 'It has never called' : `The last call was at ${memory.beatAt!.slice(0, 16).replace('T', ' ')} UTC`), nextAt: later };
  return { verdict: beatAt === null ? null : FINE, nextAt: new Date(isRunning ? stuckAt! : deadline) };
}
