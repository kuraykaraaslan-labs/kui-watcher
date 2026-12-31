// @vitest-environment node
import { expect, it } from 'vitest';
import { windowUntil } from '@/modules/maintenance/maintenance.window';
import { duration } from '@/modules/incident/incident.messages';
import { quietUntil } from './channel.quiet';

const t = (text: string): Date => new Date(text);
const night = { quietFrom: '22:00', quietTo: '07:00', timeZone: 'Europe/Berlin' };

it('quiet hours go over midnight, on the clock of the place, also when the clocks change', () => {
  expect(quietUntil(night, t('2027-01-05T20:59:00Z'))).toBeNull();
  expect(quietUntil(night, t('2027-01-05T21:00:30Z'))).toEqual(t('2027-01-06T06:00:00Z'));
  expect(quietUntil(night, t('2027-01-06T05:59:59Z'))).toEqual(t('2027-01-06T06:00:00Z'));
  expect(quietUntil(night, t('2027-01-06T06:00:00Z'))).toBeNull();
  expect(quietUntil(night, t('2027-03-27T22:00:00Z'))).toEqual(t('2027-03-28T05:00:00Z'));
  expect(quietUntil(night, t('2027-10-30T21:00:00Z'))).toEqual(t('2027-10-31T06:00:00Z'));
  expect(quietUntil({ ...night, quietTo: null }, t('2027-01-05T23:00:00Z'))).toBeNull();
});

it('maintenance: once, or repeated', () => {
  const none = { startsAt: null, endsAt: null, schedule: null, timeZone: null, minutes: null };
  const once = { ...none, startsAt: t('2027-01-05T10:00:00Z'), endsAt: t('2027-01-05T11:00:00Z') };
  expect([windowUntil(once, t('2027-01-05T09:59:59Z')), windowUntil(once, t('2027-01-05T10:00:00Z')), windowUntil(once, t('2027-01-05T11:00:00Z'))]).toEqual([null, once.endsAt, null]);
  const sundays = { ...none, schedule: '0 3 * * 0', timeZone: 'UTC', minutes: 90 };
  expect(windowUntil(sundays, t('2027-01-03T04:29:00Z'))).toEqual(t('2027-01-03T04:30:00Z'));
  expect(windowUntil(sundays, t('2027-01-03T03:00:00Z'))).toEqual(t('2027-01-03T04:30:00Z'));
  expect([windowUntil(sundays, t('2027-01-03T04:30:00Z')), windowUntil(sundays, t('2027-01-04T03:10:00Z'))]).toEqual([null, null]);
});

it('says durations with two units', () => {
  const after = (seconds: number): string => duration(t('2027-01-01T00:00:00Z'), new Date(t('2027-01-01T00:00:00Z').getTime() + seconds * 1000));
  expect([0, 45, 60, 192, 3_600, 90_061].map(after)).toEqual(['0 s', '45 s', '1 min', '3 min 12 s', '1 h', '1 d 1 h']);
});
