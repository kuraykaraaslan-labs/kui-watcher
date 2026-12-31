import { expect, it } from 'vitest';
import { safeNextPath } from './safe-next-path';

it.each([
  ['/settings/audit-log?page=2', '/settings/audit-log?page=2'],
  [null, '/'],
  ['', '/'],
  ['https://evil.example', '/'],
  ['//evil.example', '/'],
  ['/\\evil.example', '/'],
  ['/\t/evil.example', '/'],
  ['/x/..//evil.example', '/'],
  ['javascript:alert(1)', '/'],
  ['/login?next=/x', '/'],
])('%j -> %s', (input, expected) => {
  expect(safeNextPath(input)).toBe(expected);
});
