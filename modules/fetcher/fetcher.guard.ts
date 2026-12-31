import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

const NOT_PUBLIC_4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
  '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4'];
/** Only 2000::/3 is given out for the internet. Inside it, these carry an IPv4 address or are for examples. */
const NOT_PUBLIC_6 = ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'];

function listOf(ranges: string[], family: 'ipv4' | 'ipv6'): BlockList {
  const list = new BlockList();
  for (const range of ranges) {
    const [address, bits] = range.split('/') as [string, string];
    list.addSubnet(address, Number(bits), family);
  }
  return list;
}
const notPublic4 = listOf(NOT_PUBLIC_4, 'ipv4');
const notPublic6 = listOf(NOT_PUBLIC_6, 'ipv6');
const internet6 = listOf(['2000::/3'], 'ipv6');

/** Whether an address belongs to the internet. Everything that is not known to be public is refused. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !notPublic4.check(address, 'ipv4');
  return isIP(address) === 6 && !address.includes('%') && internet6.check(address, 'ipv6') && !notPublic6.check(address, 'ipv6');
}

/** This machine under its public address: the way there does not pass its firewall. */
function isOwnAddress(address: string): boolean {
  const own = new BlockList();
  for (const { address: mine, family } of Object.values(networkInterfaces()).flatMap((list) => list ?? [])) own.addAddress(mine, family === 'IPv4' ? 'ipv4' : 'ipv6');
  return own.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/** `isOrdered`: the owner named this host, and not a page or an answer that leads there. */
export type Guard = (address: string, port: number, isOrdered: boolean) => boolean;

/**
 * A private exception counts only for the host that the owner named, or every watched site could send us to it. An exception with a public
 * address is this machine itself, which everybody reaches anyway.
 * `allowed` are exact "address:port" pairs from the settings file of the server, IPv6 in brackets.
 */
export function createGuard(allowed: string[]): Guard {
  const exceptions = new Set(allowed);
  // Asked once now: a unit that forbids the question ends here, and not at every site.
  networkInterfaces();
  return (address, port, isOrdered) => (exceptions.has(`${isIP(address) === 6 ? `[${address}]` : address}:${port}`) && (isOrdered || isPublicAddress(address))) || (isPublicAddress(address) && !isOwnAddress(address));
}
