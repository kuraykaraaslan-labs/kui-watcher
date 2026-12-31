import type { CheckResult } from '@/modules/watch/watch.types';

/** What the other places say about a failure that was seen here. */
export type Opinion = 'SAME' | 'ONLY_HERE' | 'WAIT' | 'NOBODY';
export type Look = { askedAt: Date; checkResult: CheckResult | null };

/** Longer than a check there may take, with the way to it and back. */
export const PATIENCE_MS = 35_000;
/** "It is well from there" counts for so long: a site can be well there at the beginning, and gone a moment later. */
const FRESH_MS = 25_000;
/** So often a place is asked again while a failure is being looked at. */
const ASK_EVERY_MS = 8_000;

/**
 * `looks`: of the places that can be reached, since the failure began. `startedAt`: of the check here that failed.
 * One place that sees it too is enough. `isAsked`: they should look (again).
 */
export function opinionOf(looks: Look[], isAnybodyThere: boolean, startedAt: Date, now: Date): { opinion: Opinion; isAsked: boolean } {
  if (!isAnybodyThere) return { opinion: 'NOBODY', isAsked: false };
  const age = ({ askedAt }: Look): number => now.getTime() - askedAt.getTime();
  const newest = [...looks].sort((a, b) => age(a) - age(b));
  const isOpen = looks.some((look) => look.checkResult === null && age(look) < PATIENCE_MS);
  const isAsked = !isOpen && (!newest[0] || age(newest[0]) >= ASK_EVERY_MS);
  const answered = newest.find(({ checkResult }) => checkResult !== null);
  // All places are asked in the same moment, so of that moment every answer counts, and one that sees the failure is enough.
  if (answered && looks.some(({ askedAt, checkResult }) => checkResult === 'FAILED' && askedAt >= answered.askedAt)) return { opinion: 'SAME', isAsked: false };
  // Asked, and no answer came in time or the place had no network: we are alone.
  if (!isOpen && newest[0] && (newest[0].checkResult === null || newest[0].checkResult === 'NOT_MEASURED') && now.getTime() - newest[0].askedAt.getTime() < 2 * PATIENCE_MS) return { opinion: 'NOBODY', isAsked };
  const isFresh = answered !== undefined && answered.checkResult !== 'NOT_MEASURED' && startedAt.getTime() - answered.askedAt.getTime() < FRESH_MS;
  return { opinion: isFresh && !isOpen ? 'ONLY_HERE' : 'WAIT', isAsked: isAsked && !isFresh };
}
