// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { fetcherEnv } from './env.fetcher';

afterEach(() => vi.unstubAllEnvs());

it('refuses to start with a secret and does not print it', () => {
  for (const name of ['DATABASE_URL', 'ACCESS_TOKEN_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'SSO_CLIENT_SECRET']) vi.stubEnv(name, '');
  expect(fetcherEnv().FETCHER_SOCKET).toBe('run/fetcher.sock');
  vi.stubEnv('DATABASE_URL', 'postgresql://very-secret');
  expect(fetcherEnv).toThrow('The fetcher must not know DATABASE_URL');
  expect(fetcherEnv).not.toThrow('very-secret');
});
