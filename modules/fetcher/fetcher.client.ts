import 'server-only';
import { request } from 'node:http';
import { serverEnv } from '@/libs/env.server';

const TIMEOUT_MS = 3_000;

/** Whether the fetcher answers. */
export function isFetcherAlive(): Promise<boolean> {
  return new Promise((resolve) => {
    request({ socketPath: serverEnv().FETCHER_SOCKET, path: '/health', signal: AbortSignal.timeout(TIMEOUT_MS) }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    }).once('error', () => resolve(false)).end();
  });
}
