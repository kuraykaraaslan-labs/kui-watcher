import { expect, it } from 'vitest';
import { opinionOf, type Look } from './place.decide';

const now = new Date('2030-01-01T00:10:00Z');
const at = (seconds: number): Date => new Date(now.getTime() - seconds * 1000);
const look = (seconds: number, checkResult: Look['checkResult']): Look => ({ askedAt: at(seconds), checkResult });
const say = (looks: Look[], startedSecondsAgo = 1, isThere = true) => { const { opinion, isAsked } = opinionOf(looks, isThere, at(startedSecondsAgo), now); return `${opinion}${isAsked ? ', ask' : ''}`; };

it('waits for the other place, but not for ever', () => {
  expect(say([], 1, false)).toBe('NOBODY');
  expect(say([])).toBe('WAIT, ask');
  expect(say([look(5, null)])).toBe('WAIT');
  expect(say([look(36, null)])).toBe('NOBODY, ask');
  expect(say([look(10, 'NOT_MEASURED')])).toBe('NOBODY, ask');
});
it('one place that sees the failure too is enough', () => {
  expect(say([look(30, 'FAILED')])).toBe('SAME');
  expect(say([look(5, null), look(20, 'FAILED')])).toBe('SAME');
});
it('a place that says it is well does not outvote one that sees the failure in the same round', () => {
  expect(say([look(10, 'OK'), look(10, 'FAILED')])).toBe('SAME');
  expect(say([look(10, 'FAILED'), look(10, 'OK')])).toBe('SAME');
  expect(say([look(10, 'NOT_MEASURED'), look(10, 'FAILED')])).toBe('SAME');
});
it('that it is well there counts only for a short time', () => {
  expect(say([look(10, 'OK')])).toBe('ONLY_HERE');
  expect(say([look(10, 'SLOW')])).toBe('ONLY_HERE');
  expect(say([look(40, 'OK')])).toBe('WAIT, ask');
  expect(say([look(40, 'OK'), look(3, null)])).toBe('WAIT');
  // Our own check took its 20 seconds: the look from the moment before it is still good.
  expect(say([look(40, 'OK')], 20)).toBe('ONLY_HERE');
  expect(say([look(10, 'OK'), look(30, 'FAILED')])).toBe('ONLY_HERE');
});
