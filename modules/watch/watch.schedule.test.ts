// @vitest-environment node
import { expect, it } from 'vitest';
import { rhythmText, type Rhythm } from './watch.rhythm';
import { firstRegular, nextRegular, shiftOf } from './watch.schedule';

const ID = '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c11';
const every = (intervalSeconds: number): Rhythm => ({ intervalSeconds, schedule: null, timeZone: null });
const at = (schedule: string, timeZone: string): Rhythm => ({ intervalSeconds: null, schedule, timeZone });
const t = (text: string): Date => new Date(text);

it('does not drift, however long the checks take', () => {
  let planned = t('2027-01-04T10:00:00.000Z');
  for (let i = 0; i < 2_880; i++) planned = nextRegular(every(30), ID, planned, new Date(planned.getTime() + (i * 997) % 25_000));
  expect(planned.toISOString()).toBe('2027-01-05T10:00:00.000Z');
});

it('leaves out missed times and keeps its beat', () => {
  expect(nextRegular(every(300), ID, t('2027-01-04T10:00:07Z'), t('2027-01-04T13:01:00Z'))).toEqual(t('2027-01-04T13:05:07Z'));
  // Asked for by hand in between: the regular time stays.
  expect(nextRegular(every(300), ID, t('2027-01-04T10:05:00Z'), t('2027-01-04T10:01:00Z'))).toEqual(t('2027-01-04T10:05:00Z'));
});

it('"weekdays at 9" means 9 on the clock of the place, also over the weekend and the change of the clocks', () => {
  const rhythm = at('0 9 * * 1-5', 'Europe/Berlin');
  const shift = shiftOf(ID, rhythm);
  const next = (now: string) => new Date(nextRegular(rhythm, ID, t('2000-01-01T00:00:00Z'), t(now)).getTime() - shift).toISOString();
  expect(next('2027-01-08T12:00:00Z')).toBe('2027-01-11T08:00:00.000Z');
  expect(next('2027-03-26T12:00:00Z')).toBe('2027-03-29T07:00:00.000Z');
  // Between the time and the shifted time it is still today's.
  expect(nextRegular(rhythm, ID, t('2000-01-01T00:00:00Z'), new Date(t('2027-01-11T08:00:00Z').getTime() + shift - 1)).getTime()).toBe(t('2027-01-11T08:00:00Z').getTime() + shift);
});

it('spreads watches that were added together, always in the same way', () => {
  const now = t('2027-01-04T10:00:00Z');
  const firsts = Array.from({ length: 100 }, (_, i) => firstRegular(every(60), `watch-${i}`, now).getTime() - now.getTime());
  expect(new Set(firsts).size).toBeGreaterThan(90);
  expect(Math.min(...firsts)).toBeGreaterThan(29_999);
  expect(Math.max(...firsts)).toBeLessThanOrEqual(60_000);
  expect(shiftOf(ID, every(60))).toBe(shiftOf(ID, every(60)));
});

it('says a rhythm in words', () => {
  expect([30, 60, 300, 3_600, 86_400, 90].map((seconds) => rhythmText(every(seconds)))).toEqual(['Every 30 seconds', 'Every minute', 'Every 5 minutes', 'Every hour', 'Every day', 'Every 90 seconds']);
  expect(rhythmText(at('0 9 * * 1-5', 'UTC'))).toBe('0 9 * * 1-5 (UTC)');
});
