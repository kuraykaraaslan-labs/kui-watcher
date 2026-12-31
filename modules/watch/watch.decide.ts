import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';
import type { CheckReason, CheckResult, HttpSettings, WatchState } from './watch.types';

export type Verdict = { result: Exclude<CheckResult, 'NOT_MEASURED'>; reason: CheckReason | null; detail: string | null };

const RANGE = /^([1-5]\d\d)(?:-([1-5]\d\d))?$/;

/** "200-299, 401" as pairs, or null if it is not such a list. */
export function statusRanges(text: string): [number, number][] | null {
  const ranges = text.split(',').map((part) => RANGE.exec(part.trim().replace(/\s*-\s*/, '-'))).map((match) => match && [Number(match[1]), Number(match[2] ?? match[1])] as [number, number]);
  return ranges.every((range) => range !== null && range[0] <= range[1]) ? ranges as [number, number][] : null;
}

/** The parts of text that the fetcher has to look for, in the order in which `judge` expects the answers. */
export const wantedTexts = ({ mustContain, mustNotContain }: HttpSettings): string[] => [mustContain, mustNotContain].filter(Boolean);

/** Is this answer what the owner expects? */
export function judge(answer: FetchAnswer, settings: HttpSettings): Verdict {
  const failed = (reason: CheckReason, detail: string): Verdict => ({ result: 'FAILED', reason, detail });
  if (answer.failure) return failed(answer.failure.reason, answer.failure.detail);
  const { status } = answer;
  if (!statusRanges(settings.expectedStatus)?.some(([from, to]) => status !== null && status >= from && status <= to)) return failed('STATUS', `Answered with ${status} instead of ${settings.expectedStatus}`);
  const found = [...answer.found];
  if (settings.mustContain && !found.shift()) return failed('TEXT_MISSING', `"${settings.mustContain.slice(0, 200)}" is missing${answer.isCut ? ' in the first 5 MB' : ''}`);
  if (settings.mustNotContain && found.shift()) return failed('TEXT_PRESENT', `"${settings.mustNotContain.slice(0, 200)}" is there`);
  if (settings.slowMs !== null && answer.steps.total > settings.slowMs) return { result: 'SLOW', reason: null, detail: `Took ${answer.steps.total} ms, more than ${settings.slowMs} ms` };
  return { result: 'OK', reason: null, detail: null };
}

/** Looked at again 10 and 20 seconds after the first failure. */
export const AGAIN_SECONDS = [10, 10];
/** A page of others may be away for a while without anybody having to know. */
export const PAGE_AGAIN_SECONDS = [300, 1_800];
/** A certificate or a record does not change from second to second. */
export const FACT_AGAIN_SECONDS = [60, 300];
/** What a job says about itself is certain at once. */
export const AT_ONCE: number[] = [];
/** So many in a row make a watch slow, or quick again. One slow answer says nothing. */
const SLOW_IN_A_ROW = 3;

export type Standing = {
  state: WatchState;
  /** In SUSPECT the failures, in DOWN the successes, in SLOW the quick ones, otherwise the slow ones; always in a row. */
  streak: number;
};

/** `againSeconds`: look again so soon, instead of at the regular time. */
export function advance({ state, streak }: Standing, result: Verdict['result'], again: readonly number[] = AGAIN_SECONDS): Standing & { againSeconds: number | null } {
  if (result === 'FAILED') {
    // From one place only, a new failure is a question to the other one again: see PlaceService.confirm.
    if (state === 'ONE_PLACE') return { state: 'DOWN', streak: 0, againSeconds: null };
    if (state === 'DOWN') return { state, streak: 0, againSeconds: null };
    const failures = state === 'SUSPECT' ? streak + 1 : 1;
    const againSeconds = again[failures - 1] ?? null;
    return againSeconds === null ? { state: 'DOWN', streak: 0, againSeconds } : { state: 'SUSPECT', streak: failures, againSeconds };
  }
  // Two successes are asked for, because a service that is starting often answers once and fails again.
  if (state === 'DOWN' && streak === 0 && again.length > 0) return { state, streak: 1, againSeconds: again[0]! };
  const isSlow = result === 'SLOW';
  if (state === 'SLOW') {
    const quick = isSlow ? 0 : streak + 1;
    return quick === SLOW_IN_A_ROW ? { state: 'UP', streak: 0, againSeconds: null } : { state, streak: quick, againSeconds: null };
  }
  const slow = isSlow ? (state === 'UP' ? streak : 0) + 1 : 0;
  return slow === SLOW_IN_A_ROW ? { state: 'SLOW', streak: 0, againSeconds: null } : { state: 'UP', streak: slow, againSeconds: null };
}
