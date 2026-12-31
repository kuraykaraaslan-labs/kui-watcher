// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, expect, it } from 'vitest';
import { guardedFetch, type Resolve } from './fetcher.fetch';
import { createGuard, type Guard } from './fetcher.guard';
import type { FetchOrder } from './fetcher.types';

const open: { close(): unknown }[] = [];
afterAll(() => { for (const server of open) { if ('closeAllConnections' in server) (server as Server).closeAllConnections(); server.close(); } });
async function listen(server: { listen(port: number, host: string, done: () => void): unknown; address(): unknown; close(): unknown }): Promise<number> {
  open.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}
const serve = (handler: RequestListener): Promise<number> => listen(createServer(handler));
const only = (...ports: number[]): Guard => createGuard(ports.map((port) => `127.0.0.1:${port}`));
const fetchIt = (order: FetchOrder, guard: Guard, resolve?: Resolve) => guardedFetch(order, guard, new AbortController().signal, resolve);

it('reads an answer, looks for texts in it and keeps only the beginning', async () => {
  let seen: IncomingMessage['headers'] = {};
  const port = await serve((request, response) => { seen = request.headers; response.writeHead(200, { 'Content-Encoding': 'gzip', 'Set-Cookie': 'session=1', 'X-A': 'b' }).end(gzipSync(`Grüße ${'x'.repeat(5_000)} end`)); });
  const answer = await fetchIt({ url: `http://127.0.0.1:${port}/a?b=c`, headers: { 'X-Key': 'k' }, find: ['Grüße', ' end', 'no'], keepBytes: 5 }, only(port));
  expect(answer).toMatchObject({ status: 200, text: 'Grüße', found: [true, true, false], isCut: false, failure: null, headers: { 'x-a': 'b' }, steps: { name: null, tls: null } });
  expect(answer.headers).not.toHaveProperty('set-cookie');
  expect(answer.steps.connect).not.toBeNull();
  expect(seen).toMatchObject({ 'x-key': 'k', host: `127.0.0.1:${port}` });
  expect(seen['user-agent']).toContain('kui-watcher');
});

it('refuses every way to a private address', async () => {
  let hits = 0;
  const inside = await serve((_request, response) => { hits++; response.end('secret'); });
  const refusedIn = async (url: string, resolve?: Resolve, guard = createGuard([])) => {
    const { failure, text, status } = await fetchIt({ url }, guard, resolve);
    expect(failure?.reason, url).toBe('ADDRESS_REFUSED');
    expect([text, status]).not.toContain('secret');
  };
  for (const host of ['127.0.0.1', '2130706433', '0x7f.1', '017700000001', '127.1', '0', '[::1]', '[::ffff:127.0.0.1]', '[::]', '10.0.0.1', '169.254.169.254']) await refusedIn(`http://${host}:${inside}/`);
  await refusedIn('file:///etc/passwd');
  await refusedIn(`http://user:pw@127.0.0.1:${inside}/`);
  for (const addresses of [['127.0.0.1'], ['::1'], ['::ffff:127.0.0.1'], ['192.168.0.1', 'fd00::1']]) await refusedIn(`http://harmless.example:${inside}/`, async () => addresses);
  expect(hits).toBe(0);
});

it('a redirect into the private network is refused, and a changing name does not help', async () => {
  let hits = 0;
  const inside = await serve((_request, response) => { hits++; response.end('secret'); });
  const outside = await serve((request, response) => { response.writeHead(302, { Location: request.url === '/ip' ? `http://127.0.0.1:${inside}/` : `http://rebind.example:${inside}/` }).end(); });
  expect((await fetchIt({ url: `http://127.0.0.1:${outside}/ip` }, only(outside))).failure?.reason).toBe('ADDRESS_REFUSED');
  // A name is asked once for the whole order: the answer that was checked is the one that is used.
  let asked = 0;
  const changing: Resolve = async () => (asked++ === 0 ? ['127.0.0.1'] : ['10.0.0.1']);
  const answer = await fetchIt({ url: `http://rebind.example:${outside}/name` }, only(outside), changing);
  expect(answer.failure?.reason).toBe('ADDRESS_REFUSED');
  expect(asked).toBe(1);
  expect(hits).toBe(0);
});

it('follows five redirects, not six, and keeps the headers of the owner from other hosts', async () => {
  const keys: unknown[] = [];
  const other = await serve((request, response) => { keys.push(request.headers['x-key']); response.end('other'); });
  const port = await serve((request, response) => {
    const left = Number(request.url!.slice(1));
    keys.push(request.headers['x-key']);
    if (Number.isNaN(left)) response.writeHead(302, { Location: `http://127.0.0.1:${other}/` }).end();
    else if (left > 0) response.writeHead(302, { Location: `/${left - 1}` }).end();
    else response.end('here');
  });
  const base = `http://127.0.0.1:${port}`;
  expect(await fetchIt({ url: `${base}/5` }, only(port))).toMatchObject({ status: 200, redirects: 5, text: 'here', url: `${base}/0` });
  expect((await fetchIt({ url: `${base}/6` }, only(port))).failure?.reason).toBe('TOO_MANY_REDIRECTS');
  expect(await fetchIt({ url: `${base}/3`, followRedirects: false }, only(port))).toMatchObject({ status: 302, redirects: 0, failure: null });
  keys.length = 0;
  expect((await fetchIt({ url: `${base}/away`, headers: { 'X-Key': 'k' } }, only(port, other))).text).toBe('other');
  expect(keys).toEqual(['k', undefined]);
});

it('stops at 5 MB after unpacking', async () => {
  const bomb = gzipSync(Buffer.alloc(200 * 1024 * 1024));
  const port = await serve((_request, response) => { response.writeHead(200, { 'Content-Encoding': 'gzip' }).end(bomb); });
  expect(await fetchIt({ url: `http://127.0.0.1:${port}/` }, only(port))).toMatchObject({ size: 5 * 1024 * 1024, isCut: true, failure: null });
});

it('says why it did not work', async () => {
  const reasonOf = async (url: string, guard: Guard, resolve?: Resolve) => { const { failure } = await fetchIt({ url }, guard, resolve); return `${failure?.reason} ${failure?.step}`; };
  const free = await serve(() => undefined);
  await new Promise((resolve) => (open.pop() as Server).close(resolve));
  expect(await reasonOf(`http://127.0.0.1:${free}/`, only(free))).toBe('CONNECTION_REFUSED CONNECT');
  const lost = await serve((request) => { request.socket.destroy(); });
  expect(await reasonOf(`http://127.0.0.1:${lost}/`, only(lost))).toBe('CONNECTION_LOST FIRST_BYTE');
  const half = await serve((request, response) => { response.writeHead(200, { 'Content-Length': 100 }); response.write('x'); setTimeout(() => request.socket.destroy(), 50); });
  expect(await reasonOf(`http://127.0.0.1:${half}/`, only(half))).toBe('CONNECTION_LOST BODY');
  const garbled = await serve((_request, response) => { response.writeHead(200, { 'Content-Encoding': 'gzip' }).end('not packed'); });
  expect(await reasonOf(`http://127.0.0.1:${garbled}/`, only(garbled))).toBe('BAD_ANSWER BODY');
  const noHttp = await listen(createTcpServer((socket) => { socket.on('error', () => undefined).end('220 mail\r\n\r\n'); }));
  expect(await reasonOf(`http://127.0.0.1:${noHttp}/`, only(noHttp))).toBe('BAD_ANSWER FIRST_BYTE');

  const folder = mkdtempSync(path.join(tmpdir(), 'kui-watcher-tls-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=self.example', '-keyout', `${folder}/k`, '-out', `${folder}/c`], { stdio: 'ignore' });
  const secure = await listen(createTlsServer({ key: readFileSync(`${folder}/k`), cert: readFileSync(`${folder}/c`) }, (_request, response) => response.end('x')));
  expect(await reasonOf(`https://self.example:${secure}/`, only(secure), async () => ['127.0.0.1'])).toBe('CERTIFICATE TLS');
});

it('ends at once when nobody waits any more, and takes the next address if the first does not work', async () => {
  const port = await serve(() => undefined);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  const begin = Date.now();
  expect((await guardedFetch({ url: `http://127.0.0.1:${port}/` }, only(port), stop.signal)).failure).not.toBeNull();
  expect(Date.now() - begin).toBeLessThan(2_000);
  const second = await serve((_request, response) => { response.end('second'); });
  const guard: Guard = (address) => address.startsWith('127.');
  expect((await fetchIt({ url: `http://two.example:${second}/` }, guard, async () => ['127.0.0.2', '127.0.0.1'])).text).toBe('second');
});
