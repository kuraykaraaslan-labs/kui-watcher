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

it('a learned pattern can be fitted to a line in one way only, so that no page can make it run for years', () => {
  const line = (sign: string) => `abcd ${sign.repeat(30)}`;
  const begin = Date.now();
  expect(patternFor(line('!'), line('?'))).toBe('^abcd\\s+[^\\s]+$');
  expect(patternFor('id a!b!c!d x', 'id e!f!g!h x')).toBe('^id\\s+[^\\s]+\\s+x$');
  learnNoise([[line('!')], [line('?'), `${line('!')}${'!'.repeat(30)} x`]]);
  const long = (word: string) => Array.from({ length: 20_000 }, (_, i) => `${word}${i} ${'a '.repeat(i % 40)}`);
  learnNoise([long('x'), long('y')]);
  expect(Date.now() - begin).toBeLessThan(6_000);
});

it('many long lines in another order take no longer than one', () => {
  const words = (seed: number) => Array.from({ length: 100 }, (_, i) => Array.from({ length: 1_500 }, (__, j) => `w${((j * seed) % 1_499) + (j % 2 ? 0 : i * 2_000)}`).join(' '));
  const begin = process.cpuUsage();
  compare(words(7), words(11));
  const { user, system } = process.cpuUsage(begin);
  expect((user + system) / 1000).toBeLessThan(8_000);
});

it('a pattern that would never end is stopped, and a wrong one is named', () => {
  const begin = Date.now();
  expect(() => withoutNoise(['a'.repeat(40) + '!'], ['^(a+)+$'])).toThrow('takes too long');
  expect(Date.now() - begin).toBeLessThan(3_000);
  expect([patternProblem('a.*b'), patternProblem('(')]).toEqual([null, expect.any(String)]);
});
