import { expect, it } from 'vitest';
import { hideQueries, unhidden } from './hide';

it('hides what stands behind the question mark of every address, and takes it back as it was shown', () => {
  const stored = 'https://example.com/a?key=1';
  const at = new Date(0);
  expect(hideQueries({ url: stored, name: 'a?b', at, items: [{ watch: { url: stored } }, { url: 'https://example.com/' }, null] })).toEqual({ url: 'https://example.com/a?hidden', name: 'a?b', at, items: [{ watch: { url: 'https://example.com/a?hidden' } }, { url: 'https://example.com/' }, null] });
  expect([unhidden('https://example.com/a?hidden', stored), unhidden('https://example.com/b', stored)]).toEqual([stored, 'https://example.com/b']);
});
