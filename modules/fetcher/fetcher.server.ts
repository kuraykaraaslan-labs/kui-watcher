import { chmod, mkdir, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { logger } from '@/libs/logger';
import { guardedFetch } from './fetcher.fetch';
import type { Guard } from './fetcher.guard';
import { FetchOrderSchema } from './fetcher.types';

const MAX_ORDER_BYTES = 256 * 1024;

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function readOrder(request: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_ORDER_BYTES) return undefined;
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    return undefined;
  }
}

async function answer(request: IncomingMessage, response: ServerResponse, guard: Guard): Promise<void> {
  if (request.method === 'GET' && request.url === '/health') return send(response, 200, { status: 'ok' });
  if (request.method !== 'POST' || request.url !== '/fetch') return send(response, 404, { status: 'unknown' });
  const order = FetchOrderSchema.safeParse(await readOrder(request));
  if (!order.success) return send(response, 400, { status: 'invalid' });
  // Whoever asked is gone: a worker that was killed must not leave checks behind that run next to those of the new one.
  const gone = new AbortController();
  response.once('close', () => gone.abort());
  const result = await guardedFetch(order.data, guard, gone.signal);
  if (!gone.signal.aborted) send(response, 200, result);
}

/** The fetcher takes orders on a socket of the machine, never on a port, and only from members of its group. */
export async function startFetcherServer(socket: string, guard: Guard): Promise<Server> {
  await mkdir(path.dirname(path.resolve(socket)), { recursive: true });
  // Left behind by one that was killed; listening there would fail.
  await rm(socket, { force: true });
  const server = createServer((request, response) => {
    answer(request, response, guard).catch((error: unknown) => {
      logger.error('An order could not be carried out', error);
      if (!response.headersSent) send(response, 500, { status: 'failed' });
    });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(socket, resolve); });
  await chmod(socket, 0o660);
  return server;
}
