// @vitest-environment node
import { expect, it } from 'vitest';
import { isMachine, machinesOf } from './cloud.read';

it('DigitalOcean: by server and by tag, only public addresses', async () => {
  const answers: Record<string, unknown[]> = {
    '/v2/firewalls': [
      { id: 'a', name: 'web', status: 'succeeded', droplet_ids: [7], tags: [], inbound_rules: [{ protocol: 'tcp', ports: '443', sources: { addresses: ['0.0.0.0/0', '::/0'] } }, { protocol: 'tcp', ports: '22', sources: { addresses: ['192.0.2.1/32'], tags: ['office'] } }], outbound_rules: [{ protocol: 'udp', ports: '0', destinations: { addresses: ['0.0.0.0/0', '::/0'] } }] },
      { id: 'b', name: 'ping', droplet_ids: null, tags: ['all'], inbound_rules: [{ protocol: 'icmp', ports: '0', sources: { addresses: ['0.0.0.0/0'] } }], outbound_rules: null },
      { id: 'c', name: 'other', droplet_ids: [9], tags: [], inbound_rules: [{ protocol: 'tcp', ports: '1', sources: {} }], outbound_rules: [] },
    ],
    '/v2/droplets': [{ id: 7, name: 'one', tags: ['all'], networks: { v4: [{ ip_address: '10.0.0.2', type: 'private' }, { ip_address: '198.51.100.7', type: 'public' }], v6: [{ ip_address: '2001:db8::7', netmask: 64, type: 'public' }] } }],
  };
  const [machine] = await machinesOf('DIGITALOCEAN', async (path) => answers[path]!);
  expect(machine).toEqual({ name: 'one', networks: ['198.51.100.7', '2001:db8::7'], rules: ['In: TCP 443 from everywhere', 'In: TCP 22 from 192.0.2.1/32, tag office', 'Out: UDP all ports to everywhere', 'In: ICMP from 0.0.0.0/0'] });
  expect([isMachine(machine!, ['10.0.0.2']), isMachine(machine!, ['nonsense', '2001:db8::7'])]).toEqual([false, true]);
});

it('Hetzner: the firewalls of a server, and its IPv6 network', async () => {
  const answers: Record<string, unknown[]> = {
    '/v1/firewalls': [{ id: 1, name: 'f', rules: [{ direction: 'in', protocol: 'tcp', port: '80-90', source_ips: ['0.0.0.0/0', '::/0'], destination_ips: [], description: null }, { direction: 'out', protocol: 'gre', port: null, source_ips: [], destination_ips: ['192.0.2.0/24'] }] }, { id: 2, name: 'g', rules: [{ direction: 'in', protocol: 'udp', port: null, source_ips: [], destination_ips: [] }] }],
    '/v1/servers': [{ id: 5, name: 'two', public_net: { ipv4: { ip: '198.51.100.8' }, ipv6: { ip: '2001:db8:1::/64' }, firewalls: [{ id: 1, status: 'applied' }] } }, { id: 6, name: 'inner', public_net: { ipv4: null, ipv6: null, firewalls: [] } }],
  };
  const [two, inner] = await machinesOf('HETZNER', async (path) => answers[path]!);
  expect(two!.rules).toEqual(['In: TCP 80-90 from everywhere', 'Out: GRE to 192.0.2.0/24']);
  expect([isMachine(two!, ['2001:db8:1::1']), isMachine(two!, ['2001:db8:2::1']), inner!.rules]).toEqual([true, false, []]);
});
