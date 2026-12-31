import { z } from 'zod';
import { storable } from '@/libs/storable';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';

/** The list of the IANA: which registry answers for which ending. */
const LIST = 'https://data.iana.org/rdap/dns.json';
const KEEP_MS = 86_400_000;
const ListSchema = z.object({ services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])) });
const DomainSchema = z.object({ events: z.array(z.object({ eventAction: z.string(), eventDate: z.string() })).default([]) });

type Ask = (order: FetchOrder) => Promise<FetchAnswer>;
/** `UNKNOWN` is never "fine": it says why nothing can be said. */
export type Registration = { kind: 'ENDS'; at: Date; registeredAt: Date | null } | { kind: 'GONE' } | { kind: 'UNKNOWN'; detail: string } | { kind: 'FAILED'; answer: FetchAnswer };

let known: { until: number; services: Map<string, string> } | null = null;
const parsed = <T extends z.ZodType>(schema: T, text: string): z.output<T> | null => { try { return schema.parse(storable(JSON.parse(text))); } catch { return null; } };

export async function registrationOf(name: string, ask: Ask, now = Date.now()): Promise<Registration> {
  if (!known || known.until <= now) {
    const answer = await ask({ url: LIST, keepBytes: 2_000_000 });
    const list = answer.status === 200 ? parsed(ListSchema, answer.text) : null;
    if (!list) return { kind: 'FAILED', answer };
    known = { until: now + KEEP_MS, services: new Map(list.services.flatMap(([endings, places]) => endings.map((ending) => [ending.toLowerCase(), places.find((place) => place.startsWith('https:')) ?? places[0]!] as const))) };
  }
  const labels = name.split('.');
  const place = labels.slice(1).map((_, index) => known!.services.get(labels.slice(index + 1).join('.'))).find(Boolean);
  if (!place) return { kind: 'UNKNOWN', detail: `The registry of .${labels.at(-1)} does not tell by RDAP when a name ends` };
  const answer = await ask({ url: `${place.replace(/\/$/, '')}/domain/${encodeURIComponent(name)}`, headers: { Accept: 'application/rdap+json, application/json' }, keepBytes: 500_000 });
  if (answer.status === 404) return { kind: 'GONE' };
  const domain = answer.status === 200 ? parsed(DomainSchema, answer.text) : null;
  if (!domain) return { kind: 'FAILED', answer };
  const when = (action: string): Date | null => { const date = new Date(domain.events.find(({ eventAction }) => eventAction === action)?.eventDate ?? ''); return Number.isNaN(date.getTime()) ? null : date; };
  const at = when('expiration');
  return at ? { kind: 'ENDS', at, registeredAt: when('registration') } : { kind: 'UNKNOWN', detail: 'The registry answers, but does not tell the end' };
}
