import type { HostAbout } from './host.types';

export type Placed = { hostId: string; address: string | null; about: HostAbout | null };

/** Which of our servers has this address: the one that its reports come from, then what servers say about themselves. If two have it, such as one of a container bridge, it says nothing. */
export function hostAt(address: string | null, hosts: Placed[]): string | null {
  if (!address) return null;
  const seen = hosts.filter((host) => host.address === address);
  const found = seen.length > 0 ? seen : hosts.filter((host) => host.about?.addresses.includes(address));
  return found.length === 1 ? found[0]!.hostId : null;
}

/** Where a watch looks: at a server itself, at a site that was put there by hand, or at an address of one. */
export const hostOf = (watch: { hostId: string | null; serverAddress: string | null }, site: { hostId: string | null }, hosts: Placed[]): string | null => watch.hostId ?? site.hostId ?? hostAt(watch.serverAddress, hosts);
