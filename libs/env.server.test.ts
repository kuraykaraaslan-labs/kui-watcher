import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

it('names the wrong keys but never prints a value', async () => {
  vi.stubEnv('ACCESS_TOKEN_SECRET', 'too-short-secret');
  vi.stubEnv('SETTINGS_ENCRYPTION_KEY', 'not-hex');
  const { serverEnv } = await import('./env.server');
  let message = '';
  try { serverEnv(); } catch (error) { message = String(error); }
  expect(message).toContain('ACCESS_TOKEN_SECRET');
  expect(message).toContain('SETTINGS_ENCRYPTION_KEY');
  expect(message).not.toContain('too-short-secret');
  expect(message).not.toContain('not-hex');
});
