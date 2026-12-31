// @vitest-environment node
import { expect, it } from 'vitest';
import { countHit } from './rate-limit';

it('counts each address for itself and begins again after a minute', () => {
  expect([countHit('a', 0), countHit('a', 1000), countHit('b', 1000)]).toEqual([1, 2, 1]);
  expect([countHit('a', 59_999), countHit('a', 60_000)]).toEqual([3, 1]);
});

it('does not grow without end', () => {
  for (let i = 0; i < 60_000; i++) countHit(`many-${i}`, 100_000);
  const { rateLimitCounters } = globalThis as unknown as { rateLimitCounters: Map<string, unknown> };
  expect(rateLimitCounters.size).toBeLessThanOrEqual(50_000);
});
