import 'server-only';
import { z } from 'zod';
import { AppError } from '@/libs/app-error';
import { decryptSecret, encryptSecret } from '@/libs/crypto';
import type { Watch } from './entities/Watch';
import type { WatchSettingsInput } from './watch.dto';
import WatchMessages from './watch.messages';

const HeadersSchema = z.record(z.string(), z.string());
const contextOf = (watchId: string): string => `watch:${watchId}:headers`;

export function openHeaders({ watchId, headers }: Pick<Watch, 'watchId' | 'headers'>): Record<string, string> {
  return headers ? HeadersSchema.parse(JSON.parse(decryptSecret(headers, contextOf(watchId)))) : {};
}

export function closeHeaders(watchId: string, headers: Record<string, string>): Pick<Watch, 'headers' | 'headerNames'> {
  const headerNames = Object.keys(headers);
  return { headerNames, headers: headerNames.length > 0 ? encryptSecret(JSON.stringify(headers), contextOf(watchId)) : null };
}

/** Fills in the values that the panel does not know. They stay with their server: another address needs them anew. */
export function completeHeaders({ headers, url }: Pick<WatchSettingsInput, 'headers' | 'url'>, stored: Pick<Watch, 'watchId' | 'headers' | 'url'> | null): Record<string, string> {
  const needsStored = headers.some(({ value }) => value === null);
  if (needsStored && stored && new URL(stored.url).origin !== new URL(url).origin) throw new AppError(WatchMessages.OTHER_HOST, 400);
  const known = needsStored && stored ? openHeaders(stored) : {};
  return Object.fromEntries(headers.map(({ name, value }) => {
    const complete = value ?? known[name];
    if (complete === undefined) throw new AppError(WatchMessages.VALUE_MISSING, 400);
    return [name, complete];
  }));
}
