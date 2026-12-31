import { expect, it } from 'vitest';
import { csv, percent, sumUp, uptimeOf } from './history.decide';
import type { Span } from './history.types';

const at = (text: string): Date => new Date(`2030-04-${text}Z`);
const span = (kind: Span['kind'], since: string, until: string | null, plannedUntil: string | null = null): Span => ({ kind, since: at(since), until: until ? at(until) : null, plannedUntil: plannedUntil ? at(plannedUntil) : null });

it('counts time in state, without maintenance and what was not measured', () => {
  const spans = [span('UP', '01T00:00:00', '01T10:00:00'), span('DOWN', '01T10:00:00', '01T11:00:00'), span('UNKNOWN', '01T11:00:00', '01T12:00:00'), span('DOWN', '01T12:00:00', '01T14:00:00', '01T13:30:00'), span('UP', '01T14:00:00', null)];
  const hours = (from: string, to: string) => Object.values(sumUp(spans, at(from), at(to))).map((ms) => ms / 3_600_000);
  // up, down, planned, unknown
  expect(hours('01T00:00:00', '02T00:00:00')).toEqual([20, 1.5, 1.5, 1]);
  expect(hours('01T10:30:00', '01T13:00:00')).toEqual([0, 0.5, 1, 1]);
  expect(uptimeOf(sumUp(spans, at('01T11:00:00'), at('01T12:00:00')))).toBeNull();
});
it('never rounds up to 100%', () => {
  expect([1, 0.9999999, 0.99954, 0.98765, 0, null].map(percent)).toEqual(['100%', '99.999%', '99.954%', '98.76%', '0.00%', '–']);
});
it('a table cannot carry a formula', () => {
  expect(csv([['x;=1+1;', 'a; -2 b', 'a\n@x', 'a;b-c']])).toBe('x;\'=1+1;,a; \'-2 b,"a\n\'@x",a;b-c\r\n');
  expect(csv([['Name', 1, null], ['=1+1', 'a "b", c', '-x']])).toBe('Name,1,\r\n\'=1+1,"a ""b"", c",\'-x\r\n');
});
