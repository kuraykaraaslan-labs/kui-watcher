import type { FeedEntry } from '@/modules/fetcher/fetcher.types';
import type { Alarm, Decimal, Level, SourceSettings } from './source.types';

/** The first number in a text: "1.299,90 TL", "$1,299.90", "12 500", "-3 %". Null if there is none. */
export function numberIn(text: string, decimal: Decimal = 'AUTO'): number | null {
  const found = /[-\u2212]?\s?\d(?:[\d.,'\u2019]|[\s\u00a0\u202f](?=\d{3}(?!\d)))*/.exec(text)?.[0];
  if (!found) return null;
  const digits = found.replace(/[\s\u00a0\u202f'\u2019]/g, '').replace('\u2212', '-').replace(/[.,]+$/, '');
  const [comma, point] = [digits.lastIndexOf(','), digits.lastIndexOf('.')];
  let mark = decimal === 'COMMA' ? ',' : decimal === 'POINT' ? '.' : '';
  if (decimal === 'AUTO') {
    if (comma >= 0 && point >= 0) mark = comma > point ? ',' : '.';
    else if (comma >= 0 || point >= 0) {
      const one = comma >= 0 ? ',' : '.';
      const parts = digits.replace('-', '').split(one);
      // Groups of three are thousands, but nobody writes a thousand as "0.125".
      const isGrouped = parts.length > 1 && parts.slice(1).every((part) => part.length === 3) && parts[0]!.length <= 3 && parts[0] !== '0';
      mark = isGrouped ? (one === ',' ? '.' : ',') : one;
    }
  }
  const value = Number(mark === ',' ? digits.replaceAll('.', '').replace(',', '.') : digits.replaceAll(',', ''));
  return Number.isFinite(value) ? value : null;
}

const has = (text: string, part: string): boolean => text.toLocaleLowerCase('en').includes(part.toLocaleLowerCase('en'));
/** One of `only`, if there are any, and none of `without`. */
export const passes = (text: string, { only, without }: Pick<SourceSettings, 'only' | 'without'>): boolean => (only.length === 0 || only.some((part) => has(text, part))) && !without.some((part) => has(text, part));

/** What an entry is known by. Some feeds change the id when an entry is edited, others the address when it moves; both do not happen at once. */
export const keysOf = ({ id, url, title }: FeedEntry): string[] => { const keys = [id && `i ${id}`, url && `u ${url}`].filter(Boolean); return (keys.length > 0 ? keys : [`t ${title}`]).map((key) => key.replace(/\s+/g, ' ')); };

export function newEntries(known: Set<string>, entries: FeedEntry[]): FeedEntry[] {
  const seen = new Set(known);
  return entries.filter((entry) => {
    const keys = keysOf(entry);
    const isNew = !keys.some((key) => seen.has(key));
    for (const key of keys) seen.add(key);
    return isNew;
  });
}

type Version = { parts: [number, number, number]; isPre: boolean; pre: string };
/** "v1.2.3-rc.1", "release-1.2", "@scope/name@4.0.0". Null if it is no such version. */
export function versionIn(text: string): Version | null {
  const [, major, minor, patch, pre = ''] = /(?:^|[^\d.])(\d{1,9})\.(\d{1,9})(?:\.(\d{1,9}))?(?:[-.]?((?:alpha|beta|rc|pre|preview|canary|next|nightly|dev|snapshot|a|b)[\w.-]*|(?<=-)[\w.-]+))?/i.exec(text) ?? /^\D*(\d{1,9})()()()$/.exec(text) ?? [];
  return major === undefined ? null : { parts: [Number(major), Number(minor || 0), Number(patch || 0)], isPre: pre !== '', pre };
}

/** How big the step from `before` to `after` is; null if it is no step forward. */
export function stepBetween(before: Version, after: Version): Level | null {
  const index = after.parts.findIndex((part, i) => part !== before.parts[i]);
  if (index >= 0) return after.parts[index]! > before.parts[index]! ? (['MAJOR', 'MINOR', 'PATCH'] as const)[index]! : null;
  if (before.isPre && !after.isPre) return 'PATCH';
  return before.isPre && after.isPre && after.pre.localeCompare(before.pre, 'en', { numeric: true }) > 0 ? 'PATCH' : null;
}

const LEVELS: Level[] = ['PATCH', 'MINOR', 'MAJOR'];
export function isVersionWanted(newest: string | null, version: string, { level, hasPreReleases }: Pick<SourceSettings, 'level' | 'hasPreReleases'>): boolean {
  const [before, after] = [newest === null ? null : versionIn(newest), versionIn(version)];
  // A name that is no version cannot be measured, so only who wants everything hears of it.
  if (!after) return level === 'PATCH';
  if (after.isPre && !hasPreReleases) return false;
  if (level === 'PATCH' || !before) return true;
  const step = stepBetween(before, after);
  return step !== null && LEVELS.indexOf(step) >= LEVELS.indexOf(level);
}
export function isNewer(newest: string | null, version: string): boolean {
  const [before, after] = [newest === null ? null : versionIn(newest), versionIn(version)];
  return after !== null && (before === null || stepBetween(before, after) !== null);
}

export type Known = { text: string; number: number | null; isOver: boolean };
/** Is it worth a word, and is the value now beyond the limit? */
export function judgeValue(known: Known, now: { text: string; number: number | null }, { alarm, limit }: { alarm: Alarm; limit: number | null }): { isTold: boolean; isOver: boolean } {
  if (alarm === 'ANY') return { isTold: now.text !== known.text, isOver: false };
  if (now.number === null || limit === null) return { isTold: false, isOver: known.isOver };
  if (alarm === 'PERCENT') {
    const from = known.number;
    return { isTold: from !== null && (from === 0 ? now.number !== 0 : Math.abs((now.number - from) / from) * 100 >= limit), isOver: false };
  }
  const isOver = alarm === 'BELOW' ? now.number < limit : now.number > limit;
  return { isTold: isOver && !known.isOver, isOver };
}
