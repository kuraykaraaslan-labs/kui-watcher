// @vitest-environment node
import { expect, it } from 'vitest';
import { isNewer, isVersionWanted, judgeValue, newEntries, numberIn, passes, stepBetween, versionIn } from './source.decide';
import { SourceWatchDTO, tidyProject } from './source.dto';

it.each([
  ['1.299,90 TL', 1299.9], ['$1,299.90', 1299.9], ['Price: 12 500,00 €', 12500], ['12\u00a0500', 12500], ['1.299 TL', 1299], ['1,234,567', 1234567], ['4.5', 4.5], ['4,50', 4.5], ['0.125', 0.125], ['12.3456', 12.3456],
  ['-3 %', -3], ['\u221212,5', -12.5], ["1'299.50 CHF", 1299.5], ['Costs 5.', 5], ['5 of 10', 5], ['none', null], ['', null],
])('%s', (text, value) => { expect(numberIn(text)).toBe(value); });

it('the owner can say what separates the decimals', () => {
  expect([numberIn('1.299', 'POINT'), numberIn('1.299', 'COMMA'), numberIn('1,299', 'COMMA')]).toEqual([1.299, 1299, 1.299]);
});

it('an entry that moves, or is edited, is not new', () => {
  const entry = (id: string, url: string, title: string) => ({ id, url, title, text: '' });
  const known = new Set(['i 1', 'u https://a.example/1', 'i 2', 'u https://a.example/2', 't Plain']);
  expect(newEntries(known, [entry('3', 'https://a.example/3', 'New'), entry('2', 'https://a.example/moved', 'x'), entry('9', 'https://a.example/1', 'Edited'), entry('', '', 'Plain'), entry('3', 'https://a.example/3', 'Twice')]).map(({ title }) => title)).toEqual(['New']);
  expect([passes('Tea is cheap', { only: ['TEA'], without: [] }), passes('Tea advert', { only: ['tea'], without: ['Advert'] }), passes('Coffee', { only: ['tea'], without: [] })]).toEqual([true, false, false]);
});

it('knows versions and how big a step is', () => {
  const step = (a: string, b: string) => stepBetween(versionIn(a)!, versionIn(b)!);
  expect([step('v1.2.3', 'v2.0.0'), step('1.2', '1.3'), step('1.2.3', '1.2.4'), step('2.0.0', '1.9.9'), step('1.2.3', '1.2.3'), step('2.0.0-rc.9', '2.0.0-rc.10'), step('2.0.0-rc.1', '2.0.0')]).toEqual(['MAJOR', 'MINOR', 'PATCH', null, null, 'PATCH', 'PATCH']);
  expect([versionIn('@scope/name@4.0.1')?.parts, versionIn('release-17')?.parts, versionIn('nightly'), versionIn('1.0.0-beta.2')?.isPre, versionIn('1.0.0b1')?.isPre]).toEqual([[4, 0, 1], [17, 0, 0], null, true, true]);
  const wants = (level: 'PATCH' | 'MINOR' | 'MAJOR', before: string, after: string, hasPreReleases = false) => isVersionWanted(before, after, { level, hasPreReleases });
  expect([wants('MAJOR', '1.2.3', '1.3.0'), wants('MAJOR', '1.3.0', '2.0.0'), wants('MINOR', '1.2.3', '1.2.4'), wants('MINOR', '1.2.3', '2.0.0'), wants('PATCH', '2.0.0', '1.9.10'), wants('PATCH', '1.0.0', '1.1.0-rc.1'), wants('PATCH', '1.0.0', '1.1.0-rc.1', true), wants('MAJOR', '1.0.0', 'nightly')])
    .toEqual([false, true, false, true, true, false, true, false]);
  expect([isNewer(null, '1.0'), isNewer('2.0', '1.9'), isNewer('1.0', 'x')]).toEqual([true, false, false]);
});

it('a limit is told when it is crossed, not at every check', () => {
  const run = (alarm: 'BELOW' | 'ABOVE', limit: number, values: number[]) => { let known = { text: '', number: values[0]! as number | null, isOver: false }; return values.map((number) => { const now = { text: String(number), number }; const { isTold, isOver } = judgeValue(known, now, { alarm, limit }); known = { ...now, isOver }; return isTold; }); };
  expect(run('BELOW', 500, [600, 499, 480, 501, 450])).toEqual([false, true, false, false, true]);
  expect(run('ABOVE', 500, [400, 500, 501, 900])).toEqual([false, false, true, false]);
  const percent = (from: number, to: number) => judgeValue({ text: '', number: from, isOver: false }, { text: '', number: to }, { alarm: 'PERCENT', limit: 10 }).isTold;
  expect([percent(100, 109), percent(100, 110), percent(100, 90), percent(0, 1)]).toEqual([false, true, true, true]);
});

it('the settings of each kind', () => {
  const problems = (input: object) => SourceWatchDTO.safeParse({ name: 'x', url: 'a.example', watchKind: 'FEED', ...input }).error?.issues.map(({ path }) => path[0]);
  expect([problems({}), problems({ url: '' }), problems({ watchKind: 'VALUE' }), problems({ watchKind: 'VALUE', path: 'a.b', alarm: 'BELOW' }), problems({ watchKind: 'VALUE', selector: '#a' }), problems({ watchKind: 'RELEASE', url: '' }), problems({ watchKind: 'RELEASE', url: '', project: 'a/b' }), problems({ intervalSeconds: 60 })])
    .toEqual([undefined, ['url'], ['path'], ['limit'], undefined, ['project'], undefined, ['intervalSeconds']]);
  expect([tidyProject('https://github.com/a/b/releases', false), tidyProject('a', false), tidyProject('https://www.npmjs.com/package/@a/b', true), tidyProject('a b', true)]).toEqual(['a/b', null, '@a/b', null]);
});
