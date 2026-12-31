// @vitest-environment node
import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const OPEN = ['app/system/api/auth/logout/route.ts', 'app/system/api/auth/refresh/route.ts',
  'app/system/api/auth/sso/route.ts', 'app/system/api/auth/sso/callback/route.ts', 'app/system/api/auth/sso/logout/route.ts'];

it('every route under system/api asks for a rate limit and, unless listed here, for a session', () => {
  const routes = globSync('app/system/api/**/route.ts');
  expect(routes.length).toBeGreaterThanOrEqual(9);
  for (const file of routes) {
    const source = readFileSync(file, 'utf8');
    const handlers = source.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)?.length ?? 0;
    expect(handlers, file).toBeGreaterThan(0);
    expect(source.match(/await rateLimit\(/g)?.length, file).toBe(handlers);
    if (!OPEN.includes(file)) expect(source.match(/authenticate(User|Admin)ByRequest\(/g)?.length, file).toBe(handlers);
  }
});

it('there is no other entrance than the panel, its API and the health check', () => {
  expect(globSync('app/**/route.ts').filter((file) => !file.startsWith('app/system/api/')).sort()).toEqual(['app/api/health/route.ts', 'app/api/v1/[...slug]/route.ts']);
});
