// @vitest-environment node
import { expect, it } from 'vitest';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';
import { compare } from './page.compare';
import { isWanted, judgePage, pageOrder, pauseAfter, sharedLines } from './page.decide';
import { LookDTO, PageWatchDTO } from './page.dto';
import { isAllowed, Robots } from './page.robots';

const LONG = Array.from({ length: 60 }, (_, i) => `Line ${i} of an ordinary page with text`);
const answer = (page: Partial<NonNullable<FetchAnswer['page']>> | null = {}, more: Partial<FetchAnswer> = {}): FetchAnswer => ({
  url: 'https://a.example/', redirects: 0, address: null, status: 200, headers: { 'content-type': 'text/html' }, text: '', size: 1, isCut: false, found: [], failure: null, extract: null, extractProblem: null, certificate: null, shot: null, print: null,
  steps: { name: 1, connect: 1, tls: 1, firstByte: 1, total: 4 }, page: page && { title: '', lines: LONG, isMissing: false, hasCaptcha: false, hasPassword: false, feeds: [], outline: [], ...page }, ...more,
});
const all = { parts: [] };
const one = { parts: ['#price'] };

it.each([
  ['an ordinary page', answer(), all, null, null],
  ['nothing new', answer(null, { status: 304 }), all, LONG, null],
  ['a guard', answer({}, { status: 403 }), all, null, 'BLOCKED'],
  ['too many questions', answer({}, { status: 429 }), all, null, 'BLOCKED'],
  ['a guard that answers with 503', answer({}, { status: 503, headers: { 'cf-mitigated': 'challenge' } }), all, null, 'BLOCKED'],
  ['a captcha with 200', answer({ hasCaptcha: true, lines: ['Are you a person?', 'Please confirm that you are not a robot'] }), all, LONG, 'BLOCKED'],
  ['a long page with a captcha in its form', answer({ hasCaptcha: true }), all, null, null],
  ['an error page', answer({}, { status: 500 }), all, LONG, 'STATUS'],
  ['a picture', answer(null, { headers: { 'content-type': 'image/png' } }), all, null, 'NOT_A_PAGE'],
  ['a sign-in', answer({ hasPassword: true, lines: ['Sign in', 'Name and password are needed'] }, { redirects: 1 }), all, null, 'NEEDS_LOGIN'],
  ['a small form at the top of a page', answer({ hasPassword: true }), all, null, null],
  ['a part that is gone', answer({ isMissing: true, lines: [] }), one, ['5 TL'], 'PART_MISSING'],
  ['a part as short as a price', answer({ lines: ['5 TL'] }), one, ['4 TL'], null],
  ['a page for JavaScript', answer({ lines: ['Loading'] }), all, null, 'ALMOST_EMPTY'],
  ['a page that lost nearly everything', answer({ lines: ['Something went wrong, sorry'] }), all, LONG, 'ALMOST_EMPTY'],
])('%s', (_name, given, settings, before, reason) => { expect(judgePage(given, settings, before).reason).toBe(reason); });

it('the rules', () => {
  const says = (rule: 'ANY' | 'ADDED' | 'CONTAINS' | 'GONE' | 'WORDS', before: string[], after: string[], ruleText = '', ruleWords = 5) => isWanted({ rule, ruleText, ruleWords }, before, after, compare(before, after));
  expect([says('ANY', ['a'], []), says('ADDED', ['a', 'b'], ['a']), says('ADDED', ['a'], ['a', 'b'])]).toEqual([true, false, true]);
  expect([says('CONTAINS', ['Sold out'], ['In STOCK now'], 'in stock'), says('CONTAINS', ['in stock'], ['in stock!'], 'in stock')]).toEqual([true, false]);
  expect([says('GONE', ['Sold out'], ['Buy'], 'sold out'), says('GONE', ['Buy'], ['Sell'], 'sold out')]).toEqual([true, false]);
  expect([says('WORDS', ['one two'], ['one three']), says('WORDS', ['one'], ['one', 'two three four five six'])]).toEqual([false, true]);
  expect(sharedLines(['a', 'advert 1', 'b'], ['a', 'advert 2', 'b'])).toEqual(['a', 'b']);
});

it('waits as long as the other side wants, and asks for the whole page only when it needs it', () => {
  const now = new Date('2027-01-05T10:00:00Z');
  const pause = (status: number, wanted?: string) => pauseAfter({ status, headers: wanted ? { 'retry-after': wanted } : {} }, now);
  expect([pause(200), pause(404), pause(503), pause(403), pause(429, '7200'), pause(503, 'Tue, 05 Jan 2027 10:10:00 GMT'), pause(429, '99999999'), pause(429, 'soon')]).toEqual([null, null, 300, 3_600, 7_200, 600, 86_400, 3_600]);
  const known = { etag: '"1"', lastModified: null, pendingId: null };
  expect(pageOrder('https://a.example/', { parts: [], leaveOut: [] }, known).headers).toHaveProperty('If-None-Match', '"1"');
  expect(pageOrder('https://a.example/', { parts: [], leaveOut: [] }, { ...known, pendingId: 'x' }).headers).not.toHaveProperty('If-None-Match');
});

it('reads robots.txt', () => {
  const file = 'User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\nDisallow: /search*q=\n\nUser-agent: other\nUser-agent: KUI-Watcher\nDisallow: /only-us # why\n';
  const may = (path: string, text = file) => isAllowed(text, `https://a.example${path}`);
  expect([may('/only-us/x'), may('/private')]).toEqual([false, true]);
  const forAll = file.replace('KUI-Watcher', 'somebody');
  expect(['/', '/private/x', '/private/open/1', '/a/b.pdf', '/a/b.pdf?x', '/search?a=1&q=2', '/search?a=1'].map((path) => may(path, forAll))).toEqual([true, false, true, false, true, false, true]);
  expect([may('/x', 'User-agent: *\nDisallow:'), may('/x', '<html>not found</html>'), may('/x', 'User-agent: *\nDisallow: /')]).toEqual([true, true, false]);
});

it('asks once a day for robots.txt, and a server that is broken forbids nothing', async () => {
  let status = 500;
  const asked: string[] = [];
  const robots = new Robots(async ({ url }) => { asked.push(url); return answer(null, { status, text: 'User-agent: *\nDisallow: /' }); });
  expect(await robots.allows('https://a.example/x', 0)).toBe(true);
  status = 200;
  expect([await robots.allows('https://a.example/x', 1_000), await robots.allows('https://a.example/x', 700_000), await robots.allows('https://a.example/y', 800_000)]).toEqual([true, false, false]);
  expect(asked).toEqual(['https://a.example/robots.txt', 'https://a.example/robots.txt']);
});

it('the settings of a page', () => {
  const problems = (input: object) => PageWatchDTO.safeParse({ name: 'x', url: 'a.example', ...input }).error?.issues.map(({ path }) => path[0]);
  expect(problems({})).toBeUndefined();
  expect([problems({ intervalSeconds: 60 }), problems({ rhythm: 'TIMES', schedule: '* * * * *' }), problems({ rhythm: 'TIMES', schedule: '58,59 * * * *' }), problems({ rhythm: 'TIMES', schedule: '0 9 * * *' }), problems({ rule: 'CONTAINS' }), problems({ ignore: ['('] })])
    .toEqual([['intervalSeconds'], ['schedule'], ['schedule'], undefined, ['ruleText'], ['ignore']]);
  expect(LookDTO.parse({ url: 'a.example', parts: ' #a \n\n#b\n#a' }).parts).toEqual(['#a', '#b']);
});
