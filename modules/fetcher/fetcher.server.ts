import { chmod, mkdir, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';

/**
 * The fetcher takes orders on a socket of the machine, never on a port, and only from members of its group. From phase 2
 * on it opens the addresses that are watched; for now it only says that it is there.
 */
export async function startFetcherServer(socket: string): Promise<Server> {
  await mkdir(path.dirname(path.resolve(socket)), { recursive: true });
  // Left behind by one that was killed; listening there would fail.
  await rm(socket, { force: true });
  const server = createServer((request, response) => {
    const isHealth = request.method === 'GET' && request.url === '/health';
    response.writeHead(isHealth ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: isHealth ? 'ok' : 'unknown' }));
    request.resume();
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(socket, resolve); });
  await chmod(socket, 0o660);
  return server;
}
