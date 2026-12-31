import { expect, it } from 'vitest';
import { addMonths, dayOf, daysBetween, nextEnd } from './contract.dates';

it('counts in days of the calendar, also over a change of the clock and in short months', () => {
  expect(dayOf(new Date('2027-01-01T22:30:00Z'), 'Europe/Istanbul')).toBe('2027-01-02');
  expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
  expect([addMonths('2027-01-31', 1), addMonths('2027-12-15', 1), addMonths('2028-02-29', 12)]).toEqual(['2027-02-28', '2028-01-15', '2029-02-28']);
  expect(nextEnd('2027-01-31', 1, '2027-03-05')).toBe('2027-03-31');
  expect(nextEnd('2027-01-31', 1, '2027-01-31')).toBe('2027-01-31');
});
