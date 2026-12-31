// @vitest-environment node
import { expect, it } from 'vitest';
import { nextAt, together } from './channel.slowdown';
import type { Message } from './channel.types';

const now = new Date('2027-01-05T12:00:00Z');
const ago = (...minutes: number[]) => minutes.map((minute) => new Date(now.getTime() - minute * 60_000));
const wait = (sent: Date[], isUrgent = false) => (nextAt(sent, isUrgent, now).getTime() - now.getTime()) / 60_000;

it('the first few go at once, then the pauses grow, and a quiet time ends them', () => {
  expect([wait([]), wait(ago(1, 2, 3)), wait(ago(0, 1, 2, 3)), wait(ago(0, 1, 2, 3, 4)), wait(ago(0, 1, 2, 3, 4, 5, 6, 7, 8, 9))]).toEqual([0, 0, 5, 10, 60]);
  expect(wait(ago(0, 1, 2, 3, 4, 5, 6, 7, 8), true)).toBe(2);
  expect(wait(ago(0, 400, 401, 402, 403, 404))).toBe(0);
});

it('a site that goes up and down all day does not flood anybody', () => {
  const sent: Date[] = [];
  for (let minute = 0; minute < 24 * 60; minute++) { const at = new Date(now.getTime() + minute * 60_000); if (nextAt(sent, false, at) <= at) sent.push(at); }
  expect(sent.length).toBeLessThan(40);
});

it('several become one, and "down" stays "down"', () => {
  const message = (kind: Message['kind'], site: string): Message => ({ kind, subject: `${site} ${kind}`, text: 'x'.repeat(5_000), data: { watches: [{ site }] } });
  const one = message('UP', 'a');
  expect(together([one])).toBe(one);
  const all = together([message('DOWN', 'a'), message('UP', 'a'), message('SLOW', 'b')]);
  expect(all).toMatchObject({ kind: 'DOWN', subject: '3 messages: b SLOW', data: { watches: [{ site: 'a' }], messages: [{ event: 'down' }, { event: 'up' }, { event: 'slow' }] } });
  expect(all.text.length).toBeLessThan(2_200);
});
