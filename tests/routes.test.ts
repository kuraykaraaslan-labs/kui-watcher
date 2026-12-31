// @vitest-environment node
import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const OPEN = ['app/api/auth/logout/route.ts', 'app/api/auth/refresh/route.ts',
  'app/api/auth/sso/route.ts', 'app/api/auth/sso/callback/route.ts', 'app/api/auth/sso/logout/route.ts',
  // Shows only what a published status page shows.
  'app/api/badge/[slug]/[label]/route.ts',
  // The agent and its installer are public in the repository.
  'app/api/agent/install/route.ts', 'app/api/agent/program/route.ts'];

// A job calls these without a session: the address itself is the secret.
const CALLS = ['app/api/beat/[secret]/route.ts', 'app/api/beat/[secret]/[event]/route.ts'];

// The program at another place shows its token instead of a session.
const PLACES = ['app/api/places/work/route.ts', 'app/api/places/results/route.ts'];

// So does the agent of a server, and it writes only for that one.
const AGENTS = ['app/api/agent/report/route.ts'];

it('every route except the health check asks for a rate limit and, unless listed here, for a session', () => {
  const routes = globSync('app/api/**/route.ts').filter((file) => file !== 'app/api/health/route.ts');
  expect(routes.length).toBeGreaterThanOrEqual(9);
  for (const file of CALLS) expect(readFileSync(file, 'utf8')).toBe("export { beat as GET, beat as HEAD, beat as POST } from '@/modules/fact/fact.next';\n");
  expect(readFileSync('modules/fact/fact.next.ts', 'utf8').match(/await rateLimit\(/g)).toHaveLength(1);
  for (const file of routes.filter((one) => !CALLS.includes(one))) {
    const source = readFileSync(file, 'utf8');
    const handlers = source.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)?.length ?? 0;
    expect(handlers, file).toBeGreaterThan(0);
    expect(source.match(/await rateLimit\(/g)?.length, file).toBe(handlers);
    if (PLACES.includes(file)) expect(source.match(/PlaceService\.byRequest\(/g), file).toHaveLength(handlers);
    else if (AGENTS.includes(file)) expect(source.match(/HostService\.byRequest\(/g), file).toHaveLength(handlers);
    else if (!OPEN.includes(file)) expect(source.match(/authenticate(User|Admin)ByRequest\(/g)?.length, file).toBe(handlers);
  }
});

it('the API has one place', () => {
  expect(globSync('app/**/route.ts').filter((file) => !file.startsWith('app/api/'))).toEqual([]);
});
