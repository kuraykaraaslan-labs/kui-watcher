import 'server-only';
import { request } from 'node:http';
import type { z } from 'zod';
import { serverEnv } from '@/libs/env.server';
import { storable } from '@/libs/storable';
import { PAGE_SECONDS, MOST_WAITING, type BrowserOrder } from '@/modules/browser/browser.types';
import { FETCH_SECONDS, FetchAnswerSchema, PortsAnswerSchema, ProbeAnswerSchema, type FetchAnswer, type FetchOrder, type PortsAnswer, type PortsOrder, type ProbeAnswer, type ProbeOrder } from './fetcher.types';

const TIMEOUT_MS = 3_000;
/** More than the longest list or file that it may give back. */
const MOST_ANSWER_BYTES = 64_000_000;
/** The fetcher ends by itself before this. */
const FETCH_TIMEOUT_MS = (FETCH_SECONDS + 3) * 1000;
/** With the time for those before it. */
export const BROWSER_TIMEOUT_MS = (PAGE_SECONDS + 6) * 1000 * (MOST_WAITING + 1);

function isAlive(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    request({ socketPath, path: '/health', signal: AbortSignal.timeout(TIMEOUT_MS) }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    }).once('error', () => resolve(false)).end();
  });
}

/** Whether the fetcher answers. */
export const isFetcherAlive = (): Promise<boolean> => isAlive(serverEnv().FETCHER_SOCKET);
/** The browser is optional. */
export const isBrowserAlive = async (): Promise<boolean> => { const { BROWSER_SOCKET } = serverEnv(); return Boolean(BROWSER_SOCKET) && isAlive(BROWSER_SOCKET); };

function ask<T extends z.ZodType>(schema: T, socketPath: string, path: string, order: unknown, timeoutMs: number, stopped?: AbortSignal): Promise<z.output<T>> {
  const timeout = AbortSignal.timeout(timeoutMs);
  return new Promise((resolve, reject) => {
    const call = request({
      socketPath, path, method: 'POST', headers: { 'Content-Type': 'application/json' },
      agent: false, signal: stopped ? AbortSignal.any([stopped, timeout]) : timeout,
    }, (response) => {
      const parts: Buffer[] = [];
      let size = 0;
      response.on('data', (part: Buffer) => { size += part.length; if (size > MOST_ANSWER_BYTES) response.destroy(new Error('The answer of the process is too long')); else parts.push(part); });
      response.once('error', reject);
      response.once('end', () => {
        try {
          if (response.statusCode !== 200) throw new Error(`The process answered with ${response.statusCode}`);
          // Nearly all of it is text of strangers, and some of it is stored.
          resolve(schema.parse(storable(JSON.parse(Buffer.concat(parts).toString('utf8')))));
        } catch (error) {
          reject(error as Error);
        }
      });
    });
    call.once('error', reject);
    call.end(JSON.stringify(order));
  });
}

/** Throws only if the fetcher itself does not work; a site that does not is described in the answer. Aborting ends the check there too. */
export const fetchThroughFetcher = (order: FetchOrder, stopped?: AbortSignal): Promise<FetchAnswer> => ask(FetchAnswerSchema, serverEnv().FETCHER_SOCKET, '/fetch', order, FETCH_TIMEOUT_MS, stopped);
/** The same with a browser, for pages that only their scripts fill. */
export const openInBrowser = (order: BrowserOrder, stopped?: AbortSignal): Promise<FetchAnswer> => ask(FetchAnswerSchema, serverEnv().BROWSER_SOCKET, '/open', order, BROWSER_TIMEOUT_MS, stopped);
export const probeThroughFetcher = (order: ProbeOrder, stopped?: AbortSignal): Promise<ProbeAnswer> => ask(ProbeAnswerSchema, serverEnv().FETCHER_SOCKET, '/probe', order, FETCH_TIMEOUT_MS, stopped);
/** 1000 ports, each twice, take half a minute. */
export const tryPorts = (order: PortsOrder, stopped?: AbortSignal): Promise<PortsAnswer> => ask(PortsAnswerSchema, serverEnv().FETCHER_SOCKET, '/ports', order, 45_000, stopped);
