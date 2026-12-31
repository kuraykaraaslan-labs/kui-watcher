/**
 * Text of others as PostgreSQL can keep it: without NUL, without halves of a character, and without numbers that JSON does not know.
 * It works on what was read, never on the JSON text: there the same letters can be a part of something else.
 */
export function storable<T>(value: T): T {
  if (typeof value === 'string') return value.replaceAll('\0', '').toWellFormed() as T;
  if (typeof value === 'number') return (Number.isFinite(value) ? value : null) as T;
  if (Array.isArray(value)) return value.map((one) => storable<unknown>(one)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [storable(key), storable(one)])) as T;
}
