import { randomBytes } from 'node:crypto';
import { createServer, request, type IncomingMessage } from 'node:http';
import { isIP, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { checkedAddresses, connectTo, failureOf, NOT_ANSWERED, resolveOnce } from '@/modules/fetcher/fetcher.fetch';
import type { Guard } from '@/modules/fetcher/fetcher.guard';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';

/** Of one page with everything that it loads, in both directions. */
const MOST_BYTES = 60 * 1024 * 1024;

export type Proxy = {
  port: number;
  username: string;
  password: string;
  /** Why a host could not be reached, and which address it has. */
  problems: Map<string, NonNullable<FetchAnswer['failure']>>;
  addresses: Map<string, string>;
  close: () => void;
};

const bare = (host: string): string => host.replace(/^\[|\]$/g, '');

/**
 * The only way of the browser to the outside. Like the fetcher, it resolves each name itself, checks every address, and connects to
 * exactly the checked one; the browser never sees another way. A name keeps the addresses that it had first, and only `ordered`, the host that
 * the owner named, may be a private exception. It lives as long as one page and lets in only who knows the password.
 */
export async function startProxy(guard: Guard, port: number, signal: AbortSignal, ordered = ''): Promise<Proxy> {
  const [username, password] = ['page', randomBytes(24).toString('hex')];
  const expected = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  const [problems, addresses, open] = [new Map(), new Map(), new Set<Duplex>()] as [Proxy['problems'], Proxy['addresses'], Set<Duplex>];
  const resolve = resolveOnce();
  let bytes = 0;
  const isSpent = (): boolean => bytes > MOST_BYTES;
  const spend = (part: Buffer): void => { bytes += part.length; if (isSpent()) for (const each of open) each.destroy(); };

  const isKnown = ({ headers }: IncomingMessage): boolean => headers['proxy-authorization'] === expected;
  function count(socket: Duplex): void {
    open.add(socket);
    socket.on('error', () => undefined).once('close', () => open.delete(socket));
    socket.on('data', spend);
  }
  async function reach(host: string, target: number): Promise<Socket> {
    let step: 'NAME' | 'CONNECT' = 'NAME';
    try {
      if (isSpent()) throw new Error('The page has loaded too much');
      const checked = await checkedAddresses(host, target, guard, signal, resolve, host.toLowerCase() === ordered);
      step = 'CONNECT';
      addresses.set(host, checked[0]!);
      const socket = await connectTo(checked, target, signal);
      problems.delete(host);
      count(socket);
      return socket;
    } catch (error) {
      problems.set(host, failureOf(error, step, NOT_ANSWERED));
      throw error;
    }
  }

  const server = createServer((incoming, response) => {
    if (!isKnown(incoming)) { response.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="page"' }).end(); return; }
    const url = URL.parse(incoming.url ?? '');
    if (url?.protocol !== 'http:') { response.writeHead(400).end(); return; }
    void reach(bare(url.hostname), Number(url.port) || 80).then((socket) => {
      const headers = Object.fromEntries(Object.entries(incoming.headers).filter(([name]) => !['proxy-authorization', 'proxy-connection', 'connection'].includes(name)));
      const call = request({ createConnection: () => socket, method: incoming.method, path: `${url.pathname}${url.search}`, headers: { ...headers, host: url.host, connection: 'close' } }, (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      });
      call.once('error', () => response.destroy());
      response.once('close', () => socket.destroy());
      incoming.on('data', spend).pipe(call);
    }).catch(() => response.writeHead(502).end());
  });
  server.on('connect', (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
    client.on('error', () => undefined);
    if (!isKnown(incoming)) { client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="page"\r\nContent-Length: 0\r\n\r\n'); return; }
    const target = URL.parse(`http://${incoming.url}`);
    if (!target) { client.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    // URL leaves out the port 80.
    void reach(bare(target.hostname), Number(target.port) || 80).then((socket) => {
      open.add(client);
      client.once('close', () => { open.delete(client); socket.destroy(); });
      socket.once('close', () => client.destroy());
      client.on('data', spend);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) socket.write(head);
      client.pipe(socket).pipe(client);
    }).catch(() => client.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n'));
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
  const close = (): void => { for (const socket of open) socket.destroy(); server.closeAllConnections(); server.close(); };
  return { port: (server.address() as AddressInfo).port, username, password, problems, addresses, close };
}
export const hostOf = (url: string): string => { const host = bare(URL.parse(url)?.hostname ?? ''); return isIP(host) ? host : host.toLowerCase(); };
