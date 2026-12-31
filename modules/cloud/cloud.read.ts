import { createHash } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import type { CloudProvider } from './cloud.types';

/** A server at the provider: where it is, and the rules in front of it as text. `networks`: addresses, or ranges for IPv6. */
export type Machine = { name: string; networks: string[]; rules: string[] };
/** Asks one path of the provider, all pages of it, and gives back the parts under `name`. */
export type Ask = (path: string, name: string) => Promise<unknown[]>;

const strings = z.array(z.string()).nullish().transform((value) => value ?? []);
const MOST_LETTERS = 480;
const EVERYWHERE = ['0.0.0.0/0', '::/0'];
/** One line for one rule. The names of who may come in can be many. */
function lineOf(direction: 'In' | 'Out', protocol: string, ports: string | null, others: string[], isRefused = false): string {
  const isAll = EVERYWHERE.every((one) => others.includes(one));
  const rest = isAll ? others.filter((one) => !EVERYWHERE.includes(one)) : others;
  const text = [...(isAll ? ['everywhere'] : []), ...rest.sort()].join(', ') || 'nowhere';
  const all = !ports || ports === '0' || ports === 'all';
  const line = `${direction}${isRefused ? ', refused' : ''}: ${protocol.toUpperCase()}${['tcp', 'udp'].includes(protocol) ? ` ${all ? 'all ports' : ports}` : ''} ${direction === 'In' ? 'from' : 'to'} ${text}`;
  // What does not fit still has to show when it becomes another one.
  return line.length <= MOST_LETTERS ? line : `${line.slice(0, MOST_LETTERS - 40)}... (${others.length} in all, ${createHash('sha256').update(line).digest('hex').slice(0, 12)})`;
}

const DoOthers = z.object({ addresses: strings, tags: strings, load_balancer_uids: strings, droplet_ids: z.array(z.number()).nullish(), kubernetes_ids: strings }).nullish()
  .transform((one) => [...(one?.addresses ?? []), ...(one?.tags ?? []).map((tag) => `tag ${tag}`), ...(one?.load_balancer_uids ?? []).map((id) => `load balancer ${id}`), ...(one?.droplet_ids ?? []).map((id) => `droplet ${id}`), ...(one?.kubernetes_ids ?? []).map((id) => `cluster ${id}`)]);
const DoRule = z.object({ protocol: z.string(), ports: z.string().nullish(), action: z.string().nullish(), sources: DoOthers, destinations: DoOthers });
const DoFirewall = z.object({ inbound_rules: z.array(DoRule).nullish(), outbound_rules: z.array(DoRule).nullish(), droplet_ids: z.array(z.number()).nullish(), tags: strings });
const DoAddresses = z.array(z.object({ ip_address: z.string(), type: z.string() })).nullish();
const Droplet = z.object({ id: z.number(), name: z.string(), tags: strings, networks: z.object({ v4: DoAddresses, v6: DoAddresses }) });

const HzRule = z.object({ direction: z.enum(['in', 'out']), protocol: z.string(), port: z.string().nullish(), source_ips: strings, destination_ips: strings });
const HzFirewall = z.object({ id: z.number(), rules: z.array(HzRule) });
const HzServer = z.object({ id: z.number(), name: z.string(), public_net: z.object({ ipv4: z.object({ ip: z.string() }).nullish(), ipv6: z.object({ ip: z.string() }).nullish(), firewalls: z.array(z.object({ id: z.number(), status: z.string() })).nullish() }) });

/** Every server of the account with the rules of all firewalls that stand in front of it. */
export async function machinesOf(provider: CloudProvider, ask: Ask): Promise<Machine[]> {
  if (provider === 'DIGITALOCEAN') {
    const [firewalls, droplets] = [z.array(DoFirewall).parse(await ask('/v2/firewalls', 'firewalls')), z.array(Droplet).parse(await ask('/v2/droplets', 'droplets'))];
    return droplets.map(({ id, name, tags, networks }) => ({
      name, networks: [...(networks.v4 ?? []), ...(networks.v6 ?? [])].filter(({ type }) => type === 'public').map(({ ip_address: address }) => address),
      rules: firewalls.filter((one) => one.droplet_ids?.includes(id) || one.tags.some((tag) => tags.includes(tag))).flatMap(({ inbound_rules: ins, outbound_rules: outs }) => [
        ...(ins ?? []).map((rule) => lineOf('In', rule.protocol, rule.ports ?? null, rule.sources, rule.action === 'deny')),
        ...(outs ?? []).map((rule) => lineOf('Out', rule.protocol, rule.ports ?? null, rule.destinations, rule.action === 'deny')),
      ]),
    }));
  }
  const [firewalls, servers] = [z.array(HzFirewall).parse(await ask('/v1/firewalls', 'firewalls')), z.array(HzServer).parse(await ask('/v1/servers', 'servers'))];
  return servers.map(({ name, public_net: net }) => ({
    name, networks: [net.ipv4?.ip, net.ipv6?.ip].flatMap((one) => one ?? []),
    rules: firewalls.filter(({ id }) => net.firewalls?.some((one) => one.id === id)).flatMap(({ rules }) => rules.map((rule) => lineOf(rule.direction === 'in' ? 'In' : 'Out', rule.protocol, rule.port ?? null, rule.direction === 'in' ? rule.source_ips : rule.destination_ips))),
  }));
}

/** Whether one of these addresses is this machine. */
export function isMachine({ networks }: Machine, addresses: string[]): boolean {
  const list = new BlockList();
  for (const network of networks) {
    const [address, bits] = network.split('/') as [string, string?];
    const kind = isIP(address);
    if (kind) list.addSubnet(address, Number(bits ?? (kind === 6 ? 128 : 32)), kind === 6 ? 'ipv6' : 'ipv4');
  }
  return addresses.some((address) => { const kind = isIP(address); return kind !== 0 && list.check(address, kind === 6 ? 'ipv6' : 'ipv4'); });
}

/** Which of them is this server: the one that its reports come from. What the server only says about itself counts if it leads to a single one. */
export function machineOf(machines: Machine[], address: string | null, said: string[]): Machine | undefined {
  const seen = address ? machines.find((one) => isMachine(one, [address])) : undefined;
  const claimed = seen ? [] : machines.filter((one) => isMachine(one, said));
  return seen ?? (claimed.length === 1 ? claimed[0] : undefined);
}
