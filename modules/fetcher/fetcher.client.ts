import 'server-only';
import { request } from 'node:http';
import { serverEnv } from '@/libs/env.server';
import { FETCH_SECONDS, FetchAnswerSchema, type FetchAnswer, type FetchOrder } from './fetcher.types';

const TIMEOUT_MS = 3_000;
/** The fetcher ends by itself before this. */
const FETCH_TIMEOUT_MS = (FETCH_SECONDS + 3) * 1000;

/** Whether the fetcher answers. */
export function isFetcherAlive(): Promise<boolean> {
  return new Promise((resolve) => {
    request({ socketPath: serverEnv().FETCHER_SOCKET, path: '/health', signal: AbortSignal.timeout(TIMEOUT_MS) }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    }).once('error', () => resolve(false)).end();
  });
}

/** Throws only if the fetcher itself does not work; a site that does not is described in the answer. Aborting ends the check there too. */
export function fetchThroughFetcher(order: FetchOrder, stopped?: AbortSignal): Promise<FetchAnswer> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  return new Promise((resolve, reject) => {
    const call = request({
      socketPath: serverEnv().FETCHER_SOCKET, path: '/fetch', method: 'POST', headers: { 'Content-Type': 'application/json' },
      agent: false, signal: stopped ? AbortSignal.any([stopped, timeout]) : timeout,
    }, (response) => {
      const parts: Buffer[] = [];
      response.on('data', (part: Buffer) => parts.push(part));
      response.once('error', reject);
      response.once('end', () => {
        try {
          if (response.statusCode !== 200) throw new Error(`The fetcher answered with ${response.statusCode}`);
          resolve(FetchAnswerSchema.parse(JSON.parse(Buffer.concat(parts).toString('utf8'))));
        } catch (error) {
          reject(error as Error);
        }
      });
    });
    call.once('error', reject);
    call.end(JSON.stringify(order));
  });
}
