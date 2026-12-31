import { createHash } from 'node:crypto';
import { diffArrays } from 'diff';
import type { BrowserOrder, BrowserSettings } from '@/modules/browser/browser.types';
import { differenceOf } from '@/modules/browser/browser.print';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import type { Verdict } from '@/modules/watch/watch.decide';
import type { CheckReason } from '@/modules/watch/watch.types';
import { changedText, compare, type Comparison } from './page.compare';
import type { PageMemory, PageSettings } from './page.types';

const charsOf = (lines: string[]): number => lines.reduce((sum, line) => sum + line.length, 0);
/** A text shorter than this can be the page of a guard or of a sign-in; a real page around such a form is longer. */
const SHORT = 1_500;
const MIN_CHARS = 20;
/** A page that had at least so much, and now has less than a tenth of it, was not loaded properly. */
const WAS_LONG = 500;

export function pageOrder(url: string, { parts, leaveOut }: Pick<PageSettings, 'parts' | 'leaveOut'>, memory: Pick<PageMemory, 'etag' | 'lastModified' | 'pendingId'> | null): FetchOrder {
  // While a change is being confirmed, the whole page is wanted.
  const { etag, lastModified } = memory && !memory.pendingId ? memory : { etag: null, lastModified: null };
  return { url, read: { parts, leaveOut, outline: false }, headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1', ...(etag ? { 'If-None-Match': etag } : {}), ...(lastModified ? { 'If-Modified-Since': lastModified } : {}) } };
}

export const browserOrder = (url: string, { parts, leaveOut }: Pick<PageSettings, 'parts' | 'leaveOut'>, { waitFor, clickAway, region }: Omit<BrowserSettings, 'tolerance'>): BrowserOrder => ({ url, read: { parts, leaveOut, outline: false }, waitFor, clickAway, region });

/** A picture takes part in the comparison as a line: the same name as long as it looks the same, a new one when it does not. */
export function withPicture(answer: FetchAnswer, browser: BrowserSettings | null | undefined, prints: PageMemory['prints']): { answer: FetchAnswer; prints: PageMemory['prints'] } {
  const { page, print } = answer;
  if (!browser?.region || !page || !print) return { answer, prints };
  const known = prints.find((one) => differenceOf(one.print, print) <= browser.tolerance) ?? { id: createHash('sha256').update(print).digest('hex').slice(0, 8), print };
  return { answer: { ...answer, page: { ...page, lines: [...page.lines, `[Picture of ${browser.region}: ${known.id}]`] } }, prints: [known, ...prints.filter(({ id }) => id !== known.id)].slice(0, 5) };
}

/** What a watch of another kind than HTTP has in its place; it means nothing there. */
export const HTTP = { method: 'GET', followRedirects: true, expectedStatus: '200-299', mustContain: '', mustNotContain: '', slowMs: null } as const;

export const FINE: Verdict = { result: 'OK', reason: null, detail: null };
export const failed = (reason: CheckReason, detail: string): Verdict => ({ result: 'FAILED', reason, detail });

/** What is wrong with an answer of any kind, or null. */
export function refusalOf({ failure, status, headers }: FetchAnswer): Verdict | null {
  if (failure) return failed(failure.reason, failure.detail);
  if (status === 304) return null;
  if (headers['cf-mitigated'] === 'challenge' || [401, 403, 429].includes(status ?? 0)) return failed('BLOCKED', `The site does not let the watcher in (status ${status})`);
  return status === null || status < 200 || status > 299 ? failed('STATUS', `Answered with ${status}`) : null;
}

/** Can this be compared at all? What cannot is told once, and is never a change. `before`: the text it would be compared with. */
export function judgePage(answer: FetchAnswer, { parts, browser }: Pick<PageSettings, 'parts'> & Partial<Pick<PageSettings, 'browser'>>, before: string[] | null): Verdict {
  const { status, headers, page, redirects } = answer;
  if (status === 304) return FINE;
  if (page?.hasCaptcha && charsOf(page.lines) < SHORT) return failed('BLOCKED', 'The site asks whether a person is there (captcha)');
  const refusal = refusalOf(answer);
  if (refusal) return refusal;
  if (!page) return failed('NOT_A_PAGE', `This is not a page with text, but ${headers['content-type']?.split(';')[0] ?? 'unknown'}`);
  if (page.hasPassword && redirects > 0 && charsOf(page.lines) < SHORT) return failed('NEEDS_LOGIN', 'The address leads to a sign-in');
  if (page.isMissing) return failed('PART_MISSING', `The chosen part is not on the page any more: ${[...parts, browser?.waitFor, browser?.region].filter(Boolean).join(', ').slice(0, 200)}`);
  const chars = charsOf(page.lines);
  // A chosen part may be as short as a price.
  if (parts.length > 0 ? chars === 0 : chars < MIN_CHARS) return failed('ALMOST_EMPTY', browser ? 'There is almost no text, also in the browser' : 'There is almost no text. The page may need a browser');
  const had = before ? charsOf(before) : 0;
  if (parts.length === 0 && had >= WAS_LONG && chars < had / 10) return failed('ALMOST_EMPTY', `Only ${chars} letters are left of ${had}`);
  return FINE;
}

export const hashOf = (lines: string[]): string => createHash('sha256').update(lines.join('\n')).digest('hex');

const SHARED_MS = 1_500;
/** The lines that both looks have, in their order: what differs from look to look is not the page. */
export function sharedLines(a: string[], b: string[]): string[] {
  const parts = diffArrays(a, b, { timeout: SHARED_MS });
  if (parts) return parts.filter(({ added, removed }) => !added && !removed).flatMap(({ value }) => value);
  // Two long texts with little in common: then without a look at the order, which takes no time.
  const present = new Set(b);
  return a.filter((line) => present.has(line));
}

export const MOST_LOOKS = 3;

/** Does the owner want to hear of it? */
export function isWanted({ rule, ruleText, ruleWords }: Pick<PageSettings, 'rule' | 'ruleText' | 'ruleWords'>, before: string[], after: string[], comparison: Comparison): boolean {
  const has = (lines: string[]): boolean => lines.join('\n').toLowerCase().includes(ruleText.toLowerCase());
  switch (rule) {
    case 'ANY': return true;
    case 'ADDED': return changedText(comparison, 'ADDED') !== '';
    case 'CONTAINS': return has(after) && !has(before);
    case 'GONE': return has(before) && !has(after);
    case 'WORDS': return comparison.addedWords + comparison.removedWords >= ruleWords;
  }
}

/** What is new, for a message: the beginning of it. */
export function excerptOf(before: string[], after: string[], most = 2_000): { comparison: Comparison; addedText: string; removedText: string } {
  const comparison = compare(before, after);
  const cut = (text: string): string => (text.length > most ? `${text.slice(0, most).trimEnd()} ...` : text);
  return { comparison, addedText: cut(lineText(comparison, 'ADDED')), removedText: cut(lineText(comparison, 'REMOVED')) };
}

/** Whole lines, because "4" without "Tea costs" says nothing. */
const lineText = ({ rows }: Comparison, kind: 'ADDED' | 'REMOVED'): string =>
  rows.flatMap((row) => (row.kind === 'SAME' || !row.pieces.some((piece) => piece.kind === kind) ? [] : [row.pieces.filter((piece) => piece.kind === kind || piece.kind === 'SAME').map(({ text }) => text).join('')])).join('\n');

/** So long nothing is asked, in seconds: what the other side wants, or a longer pause after it refused. */
export function pauseAfter({ status, headers }: Pick<FetchAnswer, 'status' | 'headers'>, now: Date): number | null {
  if (status === null || (status !== 403 && status !== 429 && status < 500)) return null;
  const wanted = headers['retry-after'];
  const seconds = wanted === undefined ? NaN : /^\d+$/.test(wanted) ? Number(wanted) : (Date.parse(wanted) - now.getTime()) / 1000;
  return Math.min(86_400, Math.max(Number.isFinite(seconds) ? Math.ceil(seconds) : 0, status >= 500 ? 300 : 3_600));
}
