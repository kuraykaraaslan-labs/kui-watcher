import { chmod, mkdir, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { logger } from '@/libs/logger';
import type { z } from 'zod';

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

/** What a process does for others: one kind of order at one path. */
export type Service = { path: string; carryOut: (order: unknown, gone: AbortSignal) => Promise<unknown> | null };
export const service = <T extends z.ZodType>(path: string, schema: T, work: (order: z.output<T>, gone: AbortSignal) => Promise<unknown>): Service => ({
  path, carryOut: (order, gone) => { const valid = schema.safeParse(order); return valid.success ? work(valid.data, gone) : null; },
});

async function answer(request: IncomingMessage, response: ServerResponse, services: Service[]): Promise<void> {
  if (request.method === 'GET' && request.url === '/health') return send(response, 200, { status: 'ok' });
  const known = services.find(({ path: place }) => request.method === 'POST' && request.url === place);
  if (!known) return send(response, 404, { status: 'unknown' });
  const order = await readOrder(request);
  // Whoever asked is gone: a worker that was killed must not leave checks behind that run next to those of the new one.
  const gone = new AbortController();
  response.once('close', () => gone.abort());
  const work = known.carryOut(order, gone.signal);
  if (!work) return send(response, 400, { status: 'invalid' });
  const result = await work;
  if (!gone.signal.aborted) send(response, 200, result);
}

/** Orders come on a socket of the machine, never on a port, and only from members of its group. */
export async function startOrderServer(socket: string, services: Service[]): Promise<Server> {
  await mkdir(path.dirname(path.resolve(socket)), { recursive: true });
  // Left behind by one that was killed; listening there would fail.
  await rm(socket, { force: true });
  const server = createServer((request, response) => {
    answer(request, response, services).catch((error: unknown) => {
      logger.error('An order could not be carried out', error);
      if (!response.headersSent) send(response, 500, { status: 'failed' });
    });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(socket, resolve); });
  await chmod(socket, 0o660);
  return server;
}
