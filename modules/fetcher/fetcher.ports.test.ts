import { createServer, type AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { openPorts } from './fetcher.ports';

const OWN = '127.77.0.2';
const never = new AbortController().signal;

it('finds what is open, asks only what the guard lets through, and says when there is no way', async () => {
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => { server.listen(0, OWN, resolve); });
  const { port } = server.address() as AddressInfo;
  expect(await openPorts({ address: OWN, ports: [1, port], tries: 2 }, () => true, never)).toEqual({ open: [port], isReachable: true });
  expect(await openPorts({ address: OWN, ports: [1, port], tries: 1 }, (_, asked) => asked !== port, never)).toEqual({ open: [], isReachable: true });
  expect(await openPorts({ address: OWN, ports: [port], tries: 1 }, () => false, never)).toEqual({ open: [], isReachable: false });
  await new Promise((resolve) => { server.close(resolve); });
  expect((await openPorts({ address: OWN, ports: [port], tries: 1 }, () => true, never)).open).toEqual([]);
});
