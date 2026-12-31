import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import CommonMessages from '@/modules/common/common.messages';

const WINDOW_MS = 60_000;
const LIMITS = { auth: 20, api: 900, trial: 30 } as const;
const MAX_ADDRESSES = 50_000;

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
  return headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
}

/** Step 1 of every route: returns the refusal, or null to continue. */
export async function rateLimit(request: NextRequest, scope: keyof typeof LIMITS): Promise<NextResponse | null> {
  if (countHit(`${scope}:${clientAddress(request.headers)}`) <= LIMITS[scope]) return null;
  return NextResponse.json({ message: CommonMessages.TOO_MANY_REQUESTS }, { status: 429, headers: { 'Retry-After': String(WINDOW_MS / 1000) } });
}
