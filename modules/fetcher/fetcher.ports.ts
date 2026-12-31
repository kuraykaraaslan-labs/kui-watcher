import { connect } from 'node:net';
import type { Guard } from './fetcher.guard';
import type { PortsAnswer, PortsOrder } from './fetcher.types';

const WAIT_MS = 1_500;
/** Few enough that neither the server nor a router between takes it for an attack. */
const AT_ONCE = 100;

type Seen = 'OPEN' | 'CLOSED' | 'SILENT' | 'NO_WAY';
/** Only whether it opens; nothing is said and nothing is read. */
function tryOne(host: string, port: number, gone: AbortSignal): Promise<Seen> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const end = (seen: Seen): void => { clearTimeout(timer); gone.removeEventListener('abort', stop); socket.destroy(); resolve(seen); };
    const stop = (): void => end('SILENT');
    const timer = setTimeout(stop, WAIT_MS);
    gone.addEventListener('abort', stop, { once: true });
    // On its own machine a socket can by chance get the very port that it asks for, and then it talks to itself.
    socket.once('connect', () => end(socket.localPort === port && socket.localAddress === socket.remoteAddress ? 'CLOSED' : 'OPEN')).on('error', ({ code }: NodeJS.ErrnoException) => end(code === 'ENETUNREACH' || code === 'EADDRNOTAVAIL' ? 'NO_WAY' : code === 'ETIMEDOUT' ? 'SILENT' : 'CLOSED'));
  });
}

/** Which of these ports of one address are open. An address that must not be opened is not reachable. */
export async function openPorts({ address, ports, tries }: PortsOrder, guard: Guard, gone: AbortSignal): Promise<PortsAnswer> {
  const open: number[] = [];
  let waiting = ports.filter((port) => guard(address, port, true));
  let hasWay = waiting.length > 0;
  for (let round = 0; round < tries && waiting.length > 0 && hasWay && !gone.aborted; round++) {
    const again: number[] = [];
    const queue = [...waiting];
    let answers = 0;
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let port = queue.shift(); port !== undefined && !gone.aborted; port = queue.shift()) {
        const seen = await tryOne(address, port, gone);
        if (seen !== 'NO_WAY') answers++;
        if (seen === 'OPEN') open.push(port);
        else if (seen === 'SILENT') again.push(port);
      }
    }));
    hasWay = answers > 0;
    waiting = again;
  }
  return { open: open.sort((a, b) => a - b), isReachable: hasWay };
}
