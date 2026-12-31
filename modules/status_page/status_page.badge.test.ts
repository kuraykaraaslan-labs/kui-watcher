import { expect, it } from 'vitest';
import { badgeOf } from './status_page.badge';

it('a badge shows the uptime, or that it is down, and no name can break out of it', () => {
  expect(badgeOf({ label: 'Shop', state: 'UP', uptime: '99.982%' })).toContain('<title>Shop: 99.982%</title>');
  expect(badgeOf({ label: 'Shop', state: 'DOWN', uptime: '99.982%' })).toContain('<title>Shop: down</title>');
  expect(badgeOf({ label: 'Shop', state: 'UNKNOWN', uptime: '–' })).toContain('unknown');
  const hostile = badgeOf({ label: '"><script>alert(1)</script>&', state: 'UP', uptime: '100%' });
  expect(hostile).not.toContain('<script');
  expect(new DOMParser().parseFromString(hostile, 'image/svg+xml').querySelector('parsererror')).toBeNull();
});
