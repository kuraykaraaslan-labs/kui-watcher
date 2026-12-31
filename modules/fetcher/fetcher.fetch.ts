import { Resolver } from 'node:dns/promises';
import { request, type IncomingMessage } from 'node:http';
import { connect, isIP, type Socket } from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import { connect as connectTls, type TLSSocket } from 'node:tls';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Guard } from './fetcher.guard';
import { certificateOf } from './fetcher.probe';
import { extractInThread, readInThread } from './fetcher.reader';
import {
  FETCH_SECONDS, FetchOrderSchema, MAX_REDIRECTS, type Certificate, type FetchAnswer, type FetchFailure, type FetchMethod, type FetchOrder, type FetchStep,
} from './fetcher.types';

const USER_AGENT = 'kui-watcher/0.1';
/** For one address, if there is another one to try. */
const CONNECT_MS = 5_000;
const MAX_ADDRESSES = 4;
const REDIRECTS = [301, 302, 303, 307, 308];
/** Cookies can open a session, so they are not kept. */
const NOT_KEPT = ['set-cookie', 'set-cookie2'];

export class FetchError extends Error {
  constructor(public readonly reason: FetchFailure, detail: string) { super(detail); }
}
export type Resolve = (name: string, signal: AbortSignal) => Promise<string[]>;

const codeOf = (error: unknown): string => String((error as NodeJS.ErrnoException | null)?.code ?? '');

/** Not `dns.lookup`: its few threads would be held by names that hang, and then all others would wait. */
export const resolveName: Resolve = async (name, signal) => {
  const resolver = new Resolver({ timeout: 3_000, tries: 2 });
  const cancel = (): void => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const answers = await Promise.allSettled([resolver.resolve4(name), resolver.resolve6(name)]);
    signal.throwIfAborted();
    const addresses = answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
    if (addresses.length > 0) return addresses;
    const codes = answers.map((answer) => (answer.status === 'rejected' ? codeOf(answer.reason) : ''));
    if (codes.every((code) => ['ENOTFOUND', 'ENODATA'].includes(code))) throw new FetchError('NAME_NOT_FOUND', 'The name has no address');
    throw new FetchError('NAME_FAILED', `The name server did not answer properly (${codes.find((code) => !['ENOTFOUND', 'ENODATA'].includes(code))})`);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
};

export function opened<T extends Socket>(socket: T, event: 'connect' | 'secureConnect', signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = (): void => { socket.destroy(); reject(signal.reason); };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    const settle = (): void => signal.removeEventListener('abort', abort);
    socket.once(event, () => { settle(); resolve(socket); });
    socket.once('error', (error) => { settle(); socket.destroy(); reject(error); });
    socket.once('close', () => { settle(); reject(Object.assign(new Error('Closed'), { code: 'ECONNRESET' })); });
  });
}

/** To exactly the addresses that were checked, one after the other. */
export async function connectTo(addresses: string[], port: number, signal: AbortSignal): Promise<Socket> {
  let last: unknown;
  for (const [index, host] of addresses.entries()) {
    const isLast = index === addresses.length - 1;
    try {
      return await opened(connect({ host, port }), 'connect', isLast ? signal : AbortSignal.any([signal, AbortSignal.timeout(CONNECT_MS)]));
    } catch (error) {
      signal.throwIfAborted();
      last = error;
    }
  }
  throw last;
}

function ask(socket: Socket, url: URL, method: FetchMethod, body: string | undefined, headers: Record<string, string>, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    // Without `agent`: with one, also with `false`, Node would leave out `createConnection` and connect by itself, unchecked.
    const call = request({ createConnection: () => socket, method, path: `${url.pathname}${url.search}`, headers: { ...headers, Host: url.host, ...(method === 'POST' ? { 'Content-Length': Buffer.byteLength(body ?? '') } : {}) }, signal, maxHeaderSize: 64 * 1024 }, resolve);
    call.once('error', reject);
    // Nobody asked for another protocol, and without this the answer would never come to an end.
    call.once('upgrade', () => { socket.destroy(); reject(new FetchError('BAD_ANSWER', 'It changes to another protocol without being asked')); });
    call.end(method === 'POST' ? body : undefined);
  });
}

function unpacked(response: IncomingMessage): Readable {
  const kind = response.headers['content-encoding']?.trim().toLowerCase();
  const unpack = kind === 'gzip' || kind === 'x-gzip' ? createGunzip() : kind === 'br' ? createBrotliDecompress() : kind === 'deflate' ? createInflate() : null;
  // The error, if there is one, reaches whoever reads the result.
  return unpack ? pipeline(response, unpack, () => undefined) : response;
}

async function readBody(response: IncomingMessage, most: number): Promise<{ body: Buffer; isCut: boolean }> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of unpacked(response) as AsyncIterable<Buffer>) {
    parts.push(part.subarray(0, most - size));
    size += part.length;
    // Leaving the loop also ends the connection.
    if (size > most) return { body: Buffer.concat(parts), isCut: true };
  }
  return { body: Buffer.concat(parts), isCut: false };
}

function textOf(body: Buffer, contentType: string | undefined): string {
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? '')?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

export function checkedUrl(text: string, base: URL | undefined, reason: FetchFailure): URL {
  const url = URL.parse(text, base);
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new FetchError(reason, 'Only addresses with http and https are opened');
  if (url.username || url.password) throw new FetchError(reason, 'The address holds a user name or password');
  return url;
}

/** An expired, a wrong and an incomplete certificate need different work, so they are told apart. */
export function certificateProblem(code: string, certificate: Certificate | null): [FetchFailure, string] {
  if (code === 'CERT_HAS_EXPIRED') return ['CERT_EXPIRED', certificate ? `It ended on ${certificate.endsAt.slice(0, 10)}` : 'The certificate has ended'];
  if (code === 'CERT_NOT_YET_VALID') return ['CERT_EXPIRED', certificate ? `It begins only on ${certificate.startsAt.slice(0, 10)}` : 'The certificate does not count yet'];
  if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return ['CERT_NAME', certificate?.name ? `It is for another name: ${certificate.name}` : 'The certificate is for another name'];
  if (code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') return ['CERT_INCOMPLETE', 'The server does not send the certificate between its own and a known authority. Browsers often hide this, programs fail'];
  if (/SELF_SIGNED|UNABLE_TO_GET_ISSUER/.test(code)) return ['CERTIFICATE', `It does not come from a known authority (${code})`];
  return ['CERTIFICATE', `The certificate is not accepted (${code})`];
}

/** Where nothing has a time limit of its own. */
export const NOT_ANSWERED = new AbortController().signal;

export function failureOf(error: unknown, step: FetchStep, timeout: AbortSignal, seconds = FETCH_SECONDS): NonNullable<FetchAnswer['failure']> {
  const code = codeOf(error);
  const as = (reason: FetchFailure, detail: string) => ({ reason, step, detail: detail.slice(0, 500) });
  if (error instanceof FetchError) return as(error.reason, error.message);
  if (timeout.aborted) return as('TIMEOUT', `No end after ${seconds} seconds`);
  if (code === 'ECONNREFUSED') return as('CONNECTION_REFUSED', 'The server takes no connection on this port');
  if (['ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT', 'EADDRNOTAVAIL', 'EACCES', 'EPERM'].includes(code)) return as('UNREACHABLE', `There is no way to the server (${code})`);
  if (step === 'TLS' && /CERT|SIGNED|SIGNATURE|CRL|HOSTNAME/.test(code)) return as(...certificateProblem(code, null));
  if (step === 'BODY' && /^(Z_|ERR__?ERROR|ERR_BROTLI|ERR_PADDING|ERR__)/.test(code)) return as('BAD_ANSWER', `The answer could not be unpacked (${code})`);
  if (code.startsWith('HPE_')) return as('BAD_ANSWER', `The answer is not valid HTTP (${code})`);
  return as('CONNECTION_LOST', `The connection ended too early${code ? ` (${code})` : ''}`);
}

export const keptHeaders = (headers: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(headers).filter(([name]) => !NOT_KEPT.includes(name)).slice(0, 50).map(([name, value]) => [name, String(value).slice(0, 500)]));

/** A name keeps its first addresses, so that it cannot lead somewhere else a moment later. */
export function resolveOnce(resolve: Resolve = resolveName): Resolve {
  const known = new Map<string, Promise<string[]>>();
  return (name, signal) => {
    const found = known.get(name) ?? resolve(name, signal);
    known.set(name, found);
    found.catch(() => known.delete(name));
    return found;
  };
}

/** Every address of a name that may be opened. It throws if there is none. */
export async function checkedAddresses(host: string, port: number, guard: Guard, signal: AbortSignal, resolve: Resolve = resolveName, isOrdered = true): Promise<string[]> {
  const all = isIP(host) ? [host] : await resolve(host, signal);
  const checked = all.filter((address) => guard(address, port, isOrdered)).slice(0, MAX_ADDRESSES);
  if (checked.length === 0) throw new FetchError('ADDRESS_REFUSED', 'This address is not on the public internet, so it is not opened');
  return checked;
}

/**
 * Opens an address that a stranger may control. The name is resolved here, every address of it is checked, and the connection goes
 * to exactly the checked address; the same again for every redirect. It never throws: what went wrong is part of the answer.
 */
export async function guardedFetch(input: FetchOrder, guard: Guard, stopped: AbortSignal, resolve: Resolve = resolveName): Promise<FetchAnswer> {
  const order = FetchOrderSchema.parse(input);
  const timeout = AbortSignal.timeout(FETCH_SECONDS * 1000);
  const signal = AbortSignal.any([stopped, timeout]);
  const begin = performance.now();
  const spent: Record<'name' | 'connect' | 'tls' | 'firstByte', number | null> = { name: null, connect: null, tls: null, firstByte: null };
  async function timed<T>(part: keyof typeof spent, work: Promise<T>): Promise<T> {
    const from = performance.now();
    try { return await work; } finally { spent[part] = (spent[part] ?? 0) + performance.now() - from; }
  }
  const answer: Omit<FetchAnswer, 'steps' | 'failure'> = { url: order.url, redirects: 0, address: null, status: null, headers: {}, text: '', page: null, extract: null, extractProblem: null, certificate: null, shot: null, print: null, size: 0, isCut: false, found: order.find.map(() => false) };
  let step: FetchStep = 'NAME';
  let failure: FetchAnswer['failure'] = null;
  let socket: Socket | undefined;

  try {
    let url = checkedUrl(order.url, undefined, 'ADDRESS_REFUSED');
    let method: FetchMethod = order.method;
    const [firstOrigin, firstHost, resolveSame] = [url.origin, url.hostname, resolveOnce(resolve)];
    let secrets = order.headers;
    let body = order.body;
    for (;;) {
      step = 'NAME';
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
      const checked = isIP(host) ? await checkedAddresses(host, port, guard, signal, resolveSame, url.hostname === firstHost) : await timed('name', checkedAddresses(host, port, guard, signal, resolveSame, url.hostname === firstHost));

      step = 'CONNECT';
      answer.address = checked[0]!;
      socket = await timed('connect', connectTo(checked, port, signal));
      if (url.protocol === 'https:') {
        step = 'TLS';
        // No server name for a bare address: the standard does not allow one, but the certificate is still compared with it.
        const plain = socket;
        socket = await timed('tls', opened(connectTls({ socket: plain, host, ...(isIP(host) ? {} : { servername: host }), ALPNProtocols: ['http/1.1'] }), 'secureConnect', signal));
        answer.certificate = certificateOf(socket as TLSSocket);
      } else answer.certificate = null;
      // Without a listener an error between two steps would end the process.
      socket.on('error', () => undefined);

      step = 'FIRST_BYTE';
      const defaults = { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'gzip, deflate, br' };
      const response = await timed('firstByte', ask(socket, url, method, body, { ...defaults, ...secrets }, signal));
      const status = response.statusCode ?? 0;
      Object.assign(answer, { url: url.href, status, headers: keptHeaders(response.headers) });

      if (order.followRedirects && REDIRECTS.includes(status) && response.headers.location) {
        response.destroy();
        if (answer.redirects === MAX_REDIRECTS) throw new FetchError('TOO_MANY_REDIRECTS', `More than ${MAX_REDIRECTS} redirects`);
        answer.redirects++;
        url = checkedUrl(response.headers.location, url, 'BAD_REDIRECT');
        if (method === 'POST' && status < 307) method = 'GET';
        if (url.origin !== firstOrigin) {
          secrets = {};
          body = undefined;
        }
        continue;
      }

      step = 'BODY';
      const { body: content, isCut } = await readBody(response, order.maxBytes);
      const text = textOf(content, response.headers['content-type']);
      Object.assign(answer, { size: content.length, isCut, found: order.find.map((part) => text.includes(part)), text: text.slice(0, order.keepBytes) });
      const contentType = response.headers['content-type'] ?? 'text/html';
      if (order.read && /^\s*(text\/(html|plain)|application\/xhtml\+xml)/i.test(contentType)) {
        answer.page = await readInThread({ body: content, contentType, base: url.href, order: order.read }, signal).catch((error: Error) => { signal.throwIfAborted(); throw new FetchError('BAD_ANSWER', error.message); });
      }
      if (order.extract && status >= 200 && status <= 299) {
        const job = { body: content, contentType: response.headers['content-type'] ?? '', base: url.href };
        if (isCut) answer.extractProblem = `It is larger than ${Math.floor(order.maxBytes / 1024 / 1024)} MB`;
        else await extractInThread(job, order.extract, signal).then((extract) => { answer.extract = extract; }, (error: Error) => { signal.throwIfAborted(); answer.extractProblem = error.message; });
      }
      break;
    }
  } catch (error) {
    failure = failureOf(error, step, timeout);
  } finally {
    socket?.destroy();
  }
  const whole = (value: number | null): number | null => (value === null ? null : Math.round(value));
  return { ...answer, failure, steps: { name: whole(spent.name), connect: whole(spent.connect), tls: whole(spent.tls), firstByte: whole(spent.firstByte), total: Math.round(performance.now() - begin) } };
}
