import 'server-only';
import { isIPv6 } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';
import CommonMessages from '@/modules/common/common.messages';

const WINDOW_MS = 60_000;
const LIMITS = { auth: 20, api: 900, trial: 30, page: 300, import: 10, report: 60 } as const;
const MAX_ADDRESSES = 50_000;

type Scope = keyof typeof LIMITS;
type Counter = { hits: number; endsAt: number };
// One process serves the panel. Next.js may load this file more than once in it, so the counters hang on the process.
const shared = globalThis as typeof globalThis & { rateLimitCounters?: Map<string, Counter> };
const counters = (shared.rateLimitCounters ??= new Map());

/** Counts one more and returns how many there were in this window. */
export function countHit(key: string, now = Date.now()): number {
  const counter = counters.get(key);
  if (counter && counter.endsAt > now) return ++counter.hits;
  if (counters.size >= MAX_ADDRESSES) {
    for (const [name, { endsAt }] of counters) if (endsAt <= now) counters.delete(name);
    // Still full: that many addresses at once are an attack, and forgetting is better than running out of memory.
    if (counters.size >= MAX_ADDRESSES) counters.clear();
  }
  counters.set(key, { hits: 1, endsAt: now + WINDOW_MS });
  return 1;
}

/** Only as good as the proxy in front: `x-forwarded-for` can be forged by a client that connects directly. */
function clientAddress(headers: Pick<Headers, 'get'>): string {
  return networkOf(headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown');
}

/** Everybody with IPv6 has a whole /64 of addresses, so those count as one. */
export function networkOf(address: string): string {
  if (!isIPv6(address)) return address;
  // The parser of URLs writes every address in one way.
  const [head = '', tail] = new URL(`http://[${address.split('%')[0]}]/`).hostname.slice(1, -1).split('::') as [string, string?];
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const parts = tail === undefined ? first : [...first, ...Array<string>(8 - first.length - last.length).fill('0'), ...last];
  // An IPv4 address in the clothes of IPv6 is one address.
  return parts.slice(0, 5).every((part) => part === '0') && parts[5] === 'ffff' ? parts.slice(6).join(':') : `${parts.slice(0, 4).join(':')}::/64`;
}

/** The same outside of a route, such as for a page. */
export const isTooMuch = (headers: Pick<Headers, 'get'>, scope: Scope): boolean => countHit(`${scope}:${clientAddress(headers)}`) > LIMITS[scope];

/** Step 1 of every route: returns the refusal, or null to continue. */
export async function rateLimit(request: NextRequest, scope: Scope): Promise<NextResponse | null> {
  return isTooMuch(request.headers, scope) ? tooMany() : null;
}

/** For a caller that is known by more than its address. */
export const refuseMany = (scope: Scope, who: string): NextResponse | null => (countHit(`${scope} of ${who}`) <= LIMITS[scope] ? null : tooMany());

function tooMany(): NextResponse {
  return NextResponse.json({ message: CommonMessages.TOO_MANY_REQUESTS }, { status: 429, headers: { 'Retry-After': String(WINDOW_MS / 1000) } });
}
