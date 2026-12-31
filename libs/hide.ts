/** Whatever stands behind "?" may be a key. */
export const withoutQuery = (url: string): string => url.split('?')[0]!;
export const hideQuery = (url: string): string => (url.includes('?') ? `${withoutQuery(url)}?hidden` : url);

/** For who shows a key in place of a session: every field `url` of an answer without what may be a key itself. */
export function hideQueries<T>(value: T): T {
  if (Array.isArray(value)) return value.map((one) => hideQueries<unknown>(one)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, key === 'url' && typeof one === 'string' ? hideQuery(one) : hideQueries<unknown>(one)])) as T;
}
/** An address that comes back as it was shown means the one that is stored. */
export const unhidden = (given: string, stored: string): string => (given === hideQuery(stored) ? stored : given);
