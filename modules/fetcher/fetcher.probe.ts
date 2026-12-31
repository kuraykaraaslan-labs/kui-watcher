import { Resolver } from 'node:dns/promises';
import type { Socket } from 'node:net';
import { isIP } from 'node:net';
import { connect as connectTls, type PeerCertificate, type TLSSocket } from 'node:tls';
import { certificateProblem, checkedAddresses, connectTo, failureOf, FetchError, opened } from './fetcher.fetch';
import { isPublicAddress, type Guard } from './fetcher.guard';
import { type Certificate, type FetchStep, type ProbeAnswer, type ProbeOrder, type RecordType } from './fetcher.types';

const PROBE_SECONDS = 15;
const MOST_GREETING = 500;
const NOT_PUBLIC = 'an address that is not public';

/** From "Dec 31 23:59:59 2026 GMT". Null if there is no certificate. */
export function certificateOf(socket: TLSSocket): Certificate | null {
  const { valid_from: from, valid_to: to, issuer, subject } = socket.getPeerCertificate() as Partial<PeerCertificate>;
  if (!from || !to) return null;
  const text = (value: string | string[] | undefined): string => String(Array.isArray(value) ? value[0] : value ?? '').slice(0, 200);
  return { startsAt: new Date(from).toISOString(), endsAt: new Date(to).toISOString(), issuer: text(issuer?.O ?? issuer?.CN), name: text(subject?.CN) };
}

/** What the server says before it is asked: mail servers do, web servers do not. */
function greetingOf(socket: Socket, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    const end = (): void => { signal.removeEventListener('abort', abort); resolve(text.split(/\r?\n/)[0]!.slice(0, MOST_GREETING)); };
    const abort = (): void => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    socket.on('data', (part: Buffer) => { text += part.toString('utf8'); if (text.includes('\n') || text.length > MOST_GREETING) end(); }).once('close', end);
  });
}

async function recordsOf(name: string, type: RecordType, signal: AbortSignal): Promise<string[]> {
  const resolver = new Resolver({ timeout: 4_000, tries: 2 });
  signal.addEventListener('abort', () => resolver.cancel(), { once: true });
  const tidy = (value: string): string => value.toLowerCase().replace(/\.$/, '');
  try {
    switch (type) {
      case 'A': return (await resolver.resolve4(name)).sort();
      case 'AAAA': return (await resolver.resolve6(name)).sort();
      case 'CNAME': return (await resolver.resolveCname(name)).map(tidy).sort();
      case 'NS': return (await resolver.resolveNs(name)).map(tidy).sort();
      case 'MX': return (await resolver.resolveMx(name)).map(({ priority, exchange }) => `${priority} ${tidy(exchange)}`).sort();
      case 'TXT': return (await resolver.resolveTxt(name)).map((parts) => parts.join('')).sort();
      case 'CAA': return (await resolver.resolveCaa(name)).map(({ critical, ...rest }) => `${critical} ${Object.entries(rest).filter(([key]) => key !== 'type').map(([key, value]) => `${key} ${value}`).join(' ')}`).sort();
    }
  } catch (error) {
    signal.throwIfAborted();
    const code = String((error as NodeJS.ErrnoException).code);
    // The name is there, but it has no such record.
    if (code === 'ENODATA') return [];
    if (code === 'ENOTFOUND') throw new FetchError('NAME_NOT_FOUND', 'This name does not exist');
    throw new FetchError('NAME_FAILED', `The name server did not answer properly (${code})`);
  }
}

/** Small questions that are no web page. Like the fetch it never throws, and connects only to checked addresses. */
export async function probe(order: ProbeOrder, guard: Guard, stopped: AbortSignal): Promise<ProbeAnswer> {
  const timeout = AbortSignal.timeout(PROBE_SECONDS * 1000);
  const signal = AbortSignal.any([stopped, timeout]);
  const begin = performance.now();
  const answer: ProbeAnswer = { address: null, ms: 0, certificate: null, greeting: null, records: null, failure: null };
  let step: FetchStep = 'NAME';
  let socket: Socket | undefined;
  try {
    // Where the own network keeps its machines is nothing to show, not even to who may add watches.
    if (order.kind === 'DNS') answer.records = (await recordsOf(order.host, order.type, signal)).map((record) => (isIP(record) && !isPublicAddress(record) && !guard(record, 0, true) ? NOT_PUBLIC : record));
    else {
      const { host, port } = order;
      const checked = await checkedAddresses(host, port, guard, signal);
      step = 'CONNECT';
      answer.address = checked[0]!;
      socket = await connectTo(checked, port, signal);
      if (order.kind === 'TLS') {
        step = 'TLS';
        // Accepted at first, so that also a bad one can be described. Nothing is sent.
        const secure = await opened(connectTls({ socket, host, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }), 'secureConnect', signal);
        socket = secure;
        answer.certificate = certificateOf(secure);
        if (!secure.authorized) throw new FetchError(...certificateProblem(String(secure.authorizationError), answer.certificate));
      } else if (order.isGreeted) {
        step = 'FIRST_BYTE';
        answer.greeting = await greetingOf(socket, signal);
      }
    }
  } catch (error) {
    answer.failure = failureOf(error, step, timeout, PROBE_SECONDS);
  } finally {
    socket?.on('error', () => undefined).destroy();
  }
  answer.ms = Math.round(performance.now() - begin);
  return answer;
}
