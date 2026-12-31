// @vitest-environment node
import { networkInterfaces } from 'node:os';
import { expect, it } from 'vitest';
import { createGuard, isPublicAddress } from './fetcher.guard';

const PRIVATE = ['0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.9.9.9', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '198.18.0.1',
  '224.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::127.0.0.1', '64:ff9b::a00:1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0',
  'fec0::1', 'ff02::1', '2002:7f00:1::', '2001:0:4136:e378::1', '2001:db8::1', 'localhost', ''];

it('only addresses of the internet are public', () => {
  for (const address of PRIVATE) expect(isPublicAddress(address), address).toBe(false);
  for (const address of ['1.1.1.1', '93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a01:4f8::1']) expect(isPublicAddress(address), address).toBe(true);
});

it('an exception is one address with one port', () => {
  const guard = createGuard(['10.0.0.5:8080', '[fd00::5]:443']);
  expect([guard('10.0.0.5', 8080, true), guard('fd00::5', 443, true), guard('10.0.0.5', 80, true), guard('10.0.0.6', 8080, true), guard('1.1.1.1', 22, false)]).toEqual([true, true, false, false, true]);
  // Not for a host that somebody else named; only this machine under its public address is open to all anyway.
  expect([guard('10.0.0.5', 8080, false), guard('fd00::5', 443, false), createGuard(['1.1.1.1:443'])('1.1.1.1', 443, false)]).toEqual([false, false, true]);
});

it('the machine itself is refused under every address it has', () => {
  for (const { address } of Object.values(networkInterfaces()).flatMap((list) => list ?? [])) expect(createGuard([])(address, 80, true), address).toBe(false);
});
