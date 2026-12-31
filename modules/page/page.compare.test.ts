// @vitest-environment node
import { expect, it } from 'vitest';
import { changedText, compare, likeness } from './page.compare';
import { learnNoise, patternFor, patternProblem, withoutNoise } from './page.noise';

it('shows the words of a line that changed, and whole lines that came or went', () => {
  const result = compare(['Price list', 'Tea costs 4,50 TL', 'Old news of May', 'End'], ['Price list', 'Tea costs 5,00 TL', 'Coffee is new', 'End']);
  expect(result.rows).toEqual([
    { kind: 'SAME', lines: ['Price list'] },
    { kind: 'CHANGED', pieces: [{ kind: 'SAME', text: 'Tea costs ' }, { kind: 'REMOVED', text: '4' }, { kind: 'ADDED', text: '5' }, { kind: 'SAME', text: ',' }, { kind: 'REMOVED', text: '50' }, { kind: 'ADDED', text: '00' }, { kind: 'SAME', text: ' TL' }] },
    { kind: 'REMOVED', pieces: [{ kind: 'REMOVED', text: 'Old news of May' }] },
    { kind: 'ADDED', pieces: [{ kind: 'ADDED', text: 'Coffee is new' }] },
    { kind: 'SAME', lines: ['End'] },
  ]);
  expect([result.addedWords, result.removedWords]).toEqual([5, 6]);
  expect(changedText(result, 'ADDED')).toBe('500\nCoffee is new');
  expect(likeness('a b c', 'a b d')).toBeCloseTo(2 / 3);
});

it('stays quick with two long pages that share nothing', () => {
  const page = (word: string) => Array.from({ length: 15_000 }, (_, i) => `${word} ${i * 7} ${word}${i}`);
  // Its own time, not that of a busy machine.
  const begin = process.cpuUsage();
  expect(compare(page('a'), page('b')).rows.length).toBeGreaterThan(0);
  const { user, system } = process.cpuUsage(begin);
  expect((user + system) / 1000).toBeLessThan(5_000);
});

it('learns what changes at every look: clocks, counters, dates, but not the rest', () => {
  const look = (clock: string, visitors: number, article: string) => ['News', `It is ${clock} now`, `Visitors today: ${visitors}`, 'Tea costs 4,50 TL', article];
  const { patterns, unstable } = learnNoise([look('10:00:01', 1041, 'Ten ways to sleep'), look('10:00:09', 1043, 'Cars of tomorrow'), look('10:01:12', 1050, 'Why cats purr')]);
  expect(patterns).toContain('^It\\s+is\\s+\\d+:\\d+:\\d+\\s+now$');
  expect(unstable).toEqual(expect.arrayContaining(['Ten ways to sleep', 'Why cats purr']));
  expect(withoutNoise(look('23:59:59', 9, 'x y'), patterns)).toEqual(['News', 'Tea costs 4,50 TL', 'x y']);
  expect(patternFor('Updated 3 May 2027', 'Updated 4 May 2027')).toBe('^Updated\\s+\\d+\\s+[^\\s]+\\s+\\d+$');
  expect(patternFor('one two', 'red blue')).toBeNull();
});

it('a pattern that would never end is stopped, and a wrong one is named', () => {
  const begin = Date.now();
  expect(() => withoutNoise(['a'.repeat(40) + '!'], ['^(a+)+$'])).toThrow('takes too long');
  expect(Date.now() - begin).toBeLessThan(3_000);
  expect([patternProblem('a.*b'), patternProblem('(')]).toEqual([null, expect.any(String)]);
});
