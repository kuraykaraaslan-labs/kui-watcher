// @vitest-environment node
import { expect, it } from 'vitest';
import { FactWatchDTO, tidyHost } from './fact.dto';
import { judgeBeat, judgeRecords, warningOf } from './fact.decide';
import { registrationOf } from './fact.rdap';
import { FactMemorySchema } from './fact.types';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';

const now = new Date('2030-06-15T12:00:00Z');
const inDays = (days: number): Date => new Date(now.getTime() + days * 86_400_000);

it('warns 21, 7 and 1 days before, and not for certificates that are short on purpose', () => {
  const due = (left: number, whole: number | null = 90) => warningOf({ at: inDays(left), startsAt: whole === null ? null : inDays(left - whole) }, now);
  expect([30, 21, 8, 7, 2, 0.5, -1].map((left) => due(left))).toEqual([null, 21, 21, 7, 7, 1, null]);
  expect([15, 7].map((left) => due(left, 45))).toEqual([null, 7]);
  expect([3, 0.9].map((left) => due(left, 6))).toEqual([null, 1]);
  expect(due(20, null)).toBe(21);
});

it('compares records without minding case, a last point or quotes', () => {
  const judge = (records: string[], expected: string[], isExact = false) => judgeRecords(records, { expected, isExact, recordType: 'MX' });
  expect(judge(['10 mail.example.com'], ['10  Mail.Example.com.']).result).toBe('OK');
  expect(judge(['v=spf1 -all', 'other'], ['"v=spf1 -all"']).result).toBe('OK');
  expect(judge(['v=spf1 -all', 'other'], ['v=spf1 -all'], true)).toMatchObject({ reason: 'RECORD', detail: 'Not expected: "other"' });
  expect(judge([], ['a']).detail).toBe('Missing: "a". There: no MX record');
});

it('knows when a job is late, on the clock of its time zone', () => {
  const rhythm = { intervalSeconds: null, schedule: '0 3 * * *', timeZone: 'Europe/Istanbul' };
  const judge = (memory: object, at: string) => { const { verdict, nextAt } = judgeBeat(FactMemorySchema.parse({ since: '2030-01-01T00:00:00Z', ...memory }), rhythm, 1_800, new Date(at)); return [verdict?.reason ?? verdict?.result ?? null, nextAt.toISOString()]; };
  // 3:00 in Istanbul is midnight in UTC.
  expect(judge({ beatAt: '2030-06-15T00:04:00Z' }, '2030-06-15T12:00:00Z')).toEqual(['OK', '2030-06-16T00:30:00.000Z']);
  expect(judge({ beatAt: '2030-06-15T00:04:00Z' }, '2030-06-16T00:30:00Z')[0]).toBe('JOB_MISSING');
  // A clock that is some seconds ahead.
  expect(judge({ beatAt: '2030-06-14T23:59:30Z' }, '2030-06-15T00:31:00Z')).toEqual(['OK', '2030-06-16T00:30:00.000Z']);
  expect(judge({ since: '2030-06-15T12:00:00Z' }, '2030-06-15T12:00:01Z')).toEqual([null, '2030-06-16T00:30:00.000Z']);
  expect(judge({ beatAt: '2030-06-14T00:04:00Z', startedAt: '2030-06-15T00:20:00Z' }, '2030-06-15T00:35:00Z')).toEqual(['OK', '2030-06-15T00:50:00.000Z']);
});

it('understands names as people paste them', () => {
  expect(['https://Example.com/x', ' example.com. ', 'münchen.example', '_dmarc.example.com', '[2001:db8::1]', '192.0.2.4', 'a b', '', 'x..y'].map(tidyHost)).toEqual(['example.com', 'example.com', 'xn--mnchen-3ya.example', '_dmarc.example.com', '2001:db8::1', '192.0.2.4', null, null, null]);
  const fails = (input: object) => FactWatchDTO.safeParse({ name: 'x', watchKind: 'TCP', host: 'a.example', ...input }).error?.issues.map(({ path }) => path[0]);
  expect(fails({ watchKind: 'DOMAIN', intervalSeconds: 3_600 })).toEqual(['intervalSeconds']);
  expect(fails({ watchKind: 'DOMAIN', rhythm: 'TIMES', schedule: '0 * * * *', timeZone: 'UTC' })).toEqual(['schedule']);
  expect(fails({ host: 'a b' })).toEqual(['host']);
});

it('asks the registry of a name, and says "unknown" where it does not tell', async () => {
  const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body), failure: null } as FetchAnswer);
  const asked: string[] = [];
  const ask = async ({ url }: { url: string }) => {
    asked.push(url);
    if (url.includes('iana')) return answer(200, { version: '1', services: [[['example', 'test'], ['http://old.test/', 'https://rdap.test/v1/']]] });
    if (url.endsWith('/shop.example')) return answer(200, { events: [{ eventAction: 'expiration', eventDate: '2031-01-02T00:00:00Z' }] });
    return url.endsWith('/silent.example') ? answer(200, { events: [] }) : answer(url.endsWith('/busy.example') ? 429 : 404, {});
  };
  expect(await registrationOf('shop.example', ask)).toMatchObject({ kind: 'ENDS', at: new Date('2031-01-02') });
  expect((await registrationOf('silent.example', ask)).kind).toBe('UNKNOWN');
  expect((await registrationOf('gone.example', ask)).kind).toBe('GONE');
  expect((await registrationOf('busy.example', ask)).kind).toBe('FAILED');
  expect(await registrationOf('shop.nowhere', ask)).toMatchObject({ kind: 'UNKNOWN', detail: 'The registry of .nowhere does not tell by RDAP when a name ends' });
  expect(asked.filter((url) => url.includes('iana'))).toHaveLength(1);
});
