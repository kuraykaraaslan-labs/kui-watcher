import { expect, it } from 'vitest';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';
import { advance, judge, statusRanges, wantedTexts, type Standing, type Verdict } from './watch.decide';
import type { HttpSettings } from './watch.types';

const settings: HttpSettings = { method: 'GET', followRedirects: true, expectedStatus: '200-299, 401', mustContain: '', mustNotContain: '', slowMs: 1_000 };
const answer = (change: Partial<FetchAnswer> = {}): FetchAnswer => ({ url: 'https://example.com/', redirects: 0, address: null, status: 200, headers: {}, text: '', size: 0, isCut: false, found: [], page: null, extract: null, extractProblem: null, certificate: null, shot: null, print: null, failure: null, steps: { name: 1, connect: 1, tls: 1, firstByte: 1, total: 10 }, ...change });

it('judges status, texts and duration', () => {
  expect(judge(answer(), settings).result).toBe('OK');
  expect(judge(answer({ status: 401 }), settings).result).toBe('OK');
  expect(judge(answer({ status: 500 }), settings)).toMatchObject({ result: 'FAILED', reason: 'STATUS' });
  const both = { ...settings, mustContain: 'Welcome', mustNotContain: 'Error' };
  expect(wantedTexts(both)).toEqual(['Welcome', 'Error']);
  expect(judge(answer({ found: [true, false] }), both).result).toBe('OK');
  expect(judge(answer({ found: [false, false] }), both).reason).toBe('TEXT_MISSING');
  expect(judge(answer({ found: [true, true] }), both).reason).toBe('TEXT_PRESENT');
  expect(judge(answer({ found: [true] }), { ...settings, mustNotContain: 'Error' }).reason).toBe('TEXT_PRESENT');
  expect(judge(answer({ steps: { ...answer().steps, total: 1_001 } }), settings).result).toBe('SLOW');
  expect(judge(answer({ steps: { ...answer().steps, total: 9_000 } }), { ...settings, slowMs: null }).result).toBe('OK');
  expect(judge(answer({ status: null, failure: { reason: 'TIMEOUT', step: 'TLS', detail: 'x' } }), settings)).toEqual({ result: 'FAILED', reason: 'TIMEOUT', detail: 'x' });
});

it('reads lists of status numbers', () => {
  expect(statusRanges('200-299, 401')).toEqual([[200, 299], [401, 401]]);
  for (const wrong of ['', 'abc', '299-200', '200,', '99', '600']) expect(statusRanges(wrong), wrong).toBeNull();
});

function run(results: Verdict['result'][], from: Standing = { state: 'UP', streak: 0 }): string[] {
  let standing = from;
  return results.map((result) => { const next = advance(standing, result); standing = next; return `${next.state}${next.againSeconds ? `+${next.againSeconds}` : ''}`; });
}

it('says "down" only after three failures, and "up" only after two successes', () => {
  expect(run(['FAILED', 'FAILED', 'FAILED', 'FAILED', 'OK', 'FAILED', 'OK', 'OK'])).toEqual(['SUSPECT+10', 'SUSPECT+10', 'DOWN', 'DOWN', 'DOWN+10', 'DOWN', 'DOWN+10', 'UP']);
  expect(run(['FAILED', 'OK', 'FAILED', 'FAILED', 'OK'])).toEqual(['SUSPECT+10', 'UP', 'SUSPECT+10', 'SUSPECT+10', 'UP']);
  expect(run(['OK'], { state: 'NEW', streak: 0 })).toEqual(['UP']);
});

it('one slow answer does not make a watch slow, and one quick one not quick', () => {
  expect(run(['SLOW', 'SLOW', 'OK', 'SLOW', 'SLOW', 'SLOW', 'OK', 'OK', 'SLOW', 'OK', 'OK', 'OK'])).toEqual(['UP', 'UP', 'UP', 'UP', 'UP', 'SLOW', 'SLOW', 'SLOW', 'SLOW', 'SLOW', 'SLOW', 'UP']);
});
