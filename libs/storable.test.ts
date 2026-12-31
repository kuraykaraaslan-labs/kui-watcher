import { expect, it } from 'vitest';
import { storable } from './storable';

it('takes out what PostgreSQL refuses, and leaves what only looks like it', () => {
  const [backslash, nul] = [String.fromCharCode(92), String.fromCharCode(0)];
  // Seven letters that stand for nothing. In JSON they are written with two of these signs.
  const harmless = `x${backslash}u0000`;
  expect(storable({ [`a${nul}b`]: [`1${nul}2`, harmless, 1, null, undefined], half: `a${String.fromCharCode(0xd800)}` })).toEqual({ ab: ['12', harmless, 1, null, undefined], half: 'a\ufffd' });
  expect(storable(JSON.parse('{"a":1e999,"b":-1e999,"c":1.5}'))).toEqual({ a: null, b: null, c: 1.5 });
  const at = new Date();
  expect(storable({ at }).at).toBe(at);
});
