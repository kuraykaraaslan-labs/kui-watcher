import 'server-only';
import { serverEnv } from '@/libs/env.server';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import type { CheckReason } from './watch.types';

/** An answer counts for so long; many sites that fail together ask once. */
const FRESH_MS = 3_000;
export const REFERENCE_MS = 8_000;

/** Failures that look the same whether the site is away or our own network is. */
const DOUBTFUL: CheckReason[] = ['NAME_NOT_FOUND', 'NAME_FAILED', 'CONNECTION_REFUSED', 'UNREACHABLE', 'CONNECTION_LOST', 'TIMEOUT', 'SILENT'];

let last: { at: number; works: Promise<boolean> } | undefined;

async function answers(url: string): Promise<true> {
  const { status } = await fetchThroughFetcher({ url, method: 'HEAD', followRedirects: false, keepBytes: 0 }, AbortSignal.timeout(REFERENCE_MS));
  if (status === null) throw new Error('No answer');
  return true;
}

/** Whether a failure is our own: then nothing may be said about the site. One of the references is enough to show that the network is there. */
export async function isOwnFault(reason: CheckReason | null): Promise<boolean> {
  if (!reason || !DOUBTFUL.includes(reason)) return false;
  const now = Date.now();
  if (!last || now - last.at > FRESH_MS) last = { at: now, works: Promise.any(serverEnv().NETWORK_REFERENCES.map(answers)).catch(() => false) };
  return !(await last.works);
}
