import { expect, it } from 'vitest';
import { deploymentBefore, isBusy, type Known } from './deployer.decide';
import type { Deployment } from './deployer.types';

const NOW = new Date('2030-01-01T12:00:00Z');
const at = (minutes: number): string => new Date(NOW.getTime() + minutes * 60_000).toISOString();
const one = (number: number, from: number, to: number | null, project = 'shop'): Deployment => ({ project, number, status: to === null ? 'RUNNING' : 'READY', commit: null, message: null, startedAt: at(from), finishedAt: to === null ? null : at(to) });
const known = (deployments: Deployment[], seen = 0): Known[] => [{ seenAt: new Date(at(seen)), answer: { domains: [{ name: 'shop.example', project: 'shop' }, { name: 'www.shop.example', project: 'shop' }, { name: 'blog.example', project: 'blog' }], deployments } }];

it('a site is busy while its own project is deployed, and a moment after', () => {
  expect(isBusy(known([one(1, -2, null)]), 'www.shop.example', NOW)).toBe(true);
  expect(isBusy(known([one(1, -2, null)]), 'blog.example', NOW)).toBe(false);
  expect(isBusy(known([one(1, -2, -0.5)]), 'shop.example', NOW)).toBe(true);
  expect(isBusy(known([one(1, -5, -2)]), 'shop.example', NOW)).toBe(false);
  // One that hangs, or that nobody has heard of for a while, is no excuse.
  expect(isBusy(known([one(1, -40, null)]), 'shop.example', NOW)).toBe(false);
  expect(isBusy(known([one(1, -5, null)], -4), 'shop.example', NOW)).toBe(false);
});

it('names the last deployment before the failure, and none from long before or after', () => {
  const list = known([one(1, -20, -18), one(2, -10, -8), one(3, 1, 2), one(9, -3, -2, 'blog')]);
  expect(deploymentBefore(list, ['shop.example'], NOW)?.number).toBe(2);
  expect(deploymentBefore(known([one(1, -90, -60)]), ['shop.example'], NOW)).toBeNull();
  expect(deploymentBefore(known([one(1, -90, null)]), ['shop.example'], NOW)?.number).toBe(1);
  expect(deploymentBefore(list, ['other.example'], NOW)).toBeNull();
});
