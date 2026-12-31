import { createServer, type Server } from 'node:net';
import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import CloudService from '@/modules/cloud/cloud.service';
import type { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { openPorts } from '@/modules/fetcher/fetcher.ports';
import { service, startOrderServer } from '@/modules/fetcher/fetcher.server';
import { PortsOrderSchema } from '@/modules/fetcher/fetcher.types';
import { lookFromOutside } from '@/modules/host/host.outside';
import HostService from '@/modules/host/host.service';
import HostStateService from '@/modules/host/host.state.service';
import { AgreeDTO, HostWatchDTO, ReportsDTO, type Lines } from '@/modules/host/host.types';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import { MaintenanceDTO } from '@/modules/maintenance/maintenance.dto';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import { hashToken } from '@/libs/crypto';
import { testAddress } from './integration-env';
import { createAdmin } from './user';
import { closing } from './world';

const MINUTE = 60_000;
/** Loopback, but not the address on which other tests listen at the same time. */
const OWN = '127.77.0.1';
const RULES: Lines = { 'Incoming IPv4 is filtered': 'yes', ufw: 'on', 'IPv4 filter INPUT: everything else': 'DROP', 'IPv4 filter INPUT -p tcp --dport 22 -j ACCEPT': '' };
const LISTENS: Lines = { 'TCP 22 on all addresses': 'sshd' };

async function world(address = OWN) {
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  await CheckService.keepDays();
  const { hostId } = await HostService.add({ name: 'one', tags: [] }, userId);
  const keeper = new WatchKeeper(new AbortController().signal);
  const look = async (now: Date): Promise<void> => { for (let i = 0; i < 3; i++) await keeper.round(now); await keeper.settled(); };
  let last = '';
  /** Like the agent: the lines go along only when they are new. */
  const report = async (now: number, states: Record<string, Lines>, upSince = '2026-01-01T00:00:00Z'): Promise<void> => {
    const at = new Date(now).toISOString();
    const isNew = JSON.stringify(states) !== last;
    last = JSON.stringify(states);
    const told = Object.fromEntries(Object.entries(states).map(([topic, lines]) => [topic, { hash: hashToken(JSON.stringify(Object.entries(lines).sort())), ...(isNew ? { lines } : {}) }]));
    await HostService.receive(hostId, ReportsDTO.parse({ version: 1, agent: '0.1.0', now: at, reports: [{ at, upSince, values: { cpu: 1 }, items: [], hasRoot: true, states: told }] }), address, new Date(now));
    await look(new Date(now));
  };
  const watchFor = async (topic: string) => (await (await systemRepository(Watch)).findBy({ hostId })).find(({ health }) => health!.topic === topic)!;
  const standing = async (topic: string) => { const { watchState, lastDetail, isMeasured } = await watchFor(topic); return [isMeasured ? watchState : 'UNKNOWN', lastDetail]; };
  return { userId, hostId, look, report, watchFor, standing };
}
const messages = async () => (await (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } })).map(({ deliveryKind, text }) => [deliveryKind, text] as [string, string]);

it('a new port, a deleted rule and a firewall that is off are told; another order and a restart are not', async () => {
  const { userId, hostId, report, watchFor, standing } = await world();
  let now = Date.now() - 60 * MINUTE;
  const usual = { LISTENING: LISTENS, FIREWALL: RULES };
  await report(now, usual);
  expect([await standing('LISTENING'), await standing('FIREWALL')]).toEqual([['UP', null], ['UP', null]]);
  // It started again, and loads the same in another order. For some minutes half of it is missing.
  const started = new Date(now + 30_000).toISOString();
  await report(now += MINUTE, { LISTENING: {}, FIREWALL: { 'Incoming IPv4 is filtered': 'yes', ufw: 'on' } }, started);
  await report(now += MINUTE, { LISTENING: LISTENS, FIREWALL: Object.fromEntries(Object.entries(RULES).reverse()) }, started);
  expect([await standing('LISTENING'), await standing('FIREWALL')]).toEqual([['UP', null], ['UP', null]]);
  await report(now += 10 * MINUTE, usual, started);
  // A new program that listens: at once.
  await report(now += MINUTE, { ...usual, LISTENING: { ...LISTENS, 'TCP 8080 on all addresses': 'python3' } });
  expect(await standing('LISTENING')).toEqual(['DOWN', 'New: TCP 8080 on all addresses (python3)']);
  await IncidentService.round(new Date(Date.now() + 60_000));
  // One more hides behind the open incident unless it is told as well.
  const two = { ...LISTENS, 'TCP 8080 on all addresses': 'python3', 'TCP 4444 on all addresses': 'nc' };
  await report(now += MINUTE, { ...usual, LISTENING: two });
  await report(now += MINUTE, { ...usual, LISTENING: two });
  expect((await messages()).map(([kind]) => kind).sort()).toEqual(['ATTENTION', 'DOWN']);
  // "That was me": only what was seen, and with a note.
  const [row] = await HostStateService.list(hostId, 'LISTENING', userId);
  expect([row!.difference.added, row!.agreed!.by]).toEqual([{ 'TCP 8080 on all addresses': 'python3', 'TCP 4444 on all addresses': 'nc' }, null]);
  await expect(HostStateService.agree(hostId, AgreeDTO.parse({ topic: 'LISTENING', hash: 'another' }), userId)).rejects.toThrow('changed since');
  await HostStateService.agree(hostId, AgreeDTO.parse({ topic: 'LISTENING', hash: row!.hash, note: 'for a test' }), userId);
  await report(now += MINUTE, { ...usual, LISTENING: two });
  expect(await standing('LISTENING')).toEqual(['UP', null]);
  const [after] = await HostStateService.list(hostId, 'LISTENING', userId);
  expect(after!.versions.map(({ note, difference }) => [note, Object.keys(difference.added).length])).toEqual([['for a test', 2], ['', 0]]);
  expect(await (await systemRepository(AuditLog)).countBy({ userId, action: 'SECURITY_SEEN' })).toBe(1);
  // One that is gone may be starting again: two minutes, and then one message without an incident.
  await report(now += MINUTE, usual);
  expect(await standing('LISTENING')).toEqual(['UP', null]);
  await report(now += 2 * MINUTE, usual);
  expect((await standing('LISTENING'))[0]).toBe('SLOW');
  // A deleted rule.
  const { 'IPv4 filter INPUT -p tcp --dport 22 -j ACCEPT': deleted, ...less } = RULES;
  expect(deleted).toBe('');
  await report(now += MINUTE, { LISTENING: LISTENS, FIREWALL: less });
  await report(now += 2 * MINUTE, { LISTENING: LISTENS, FIREWALL: less });
  expect(await standing('FIREWALL')).toEqual(['DOWN', '1 rule gone']);
  await report(now += MINUTE, usual);
  await report(now += MINUTE, usual);
  expect((await standing('FIREWALL'))[0]).toBe('UP');
  // Switched off: with the first report.
  await report(now += MINUTE, { LISTENING: LISTENS, FIREWALL: { 'Incoming IPv4 is filtered': 'no', ufw: 'off' } });
  expect(await standing('FIREWALL')).toEqual(['DOWN', 'ufw is switched off; Incoming IPv4 is not filtered any more; 2 rules gone']);
  // Left out by a pattern.
  await HostService.change((await watchFor('LISTENING')).watchId, HostWatchDTO.parse({ name: 'Who listens', ignored: 'TCP 4444 *\n * python3 ' }), userId);
  await report(now += MINUTE, { LISTENING: LISTENS, FIREWALL: RULES });
  expect((await standing('LISTENING'))[0]).toBe('UP');
  // If the part for root stands still, nothing is said.
  await report(now += 15 * MINUTE, {});
  expect(await standing('LISTENING')).toEqual(['UNKNOWN', expect.stringContaining('kui-watcher-agent-root.timer')]);
}, 40_000);

it('during a planned time of work it is quiet, and afterwards it is told what is different', async () => {
  const { userId, report, standing } = await world();
  let now = Date.now();
  await report(now, { LISTENING: LISTENS });
  await MaintenanceService.add(MaintenanceDTO.parse({ name: 'Work', kind: 'ONCE', startsAt: new Date(now - MINUTE).toISOString(), endsAt: new Date(now + 60 * MINUTE).toISOString() }), userId);
  await report(now += MINUTE, { LISTENING: { ...LISTENS, 'TCP 81 on all addresses': 'nginx' } });
  await report(now += MINUTE, { LISTENING: { ...LISTENS, 'TCP 82 on all addresses': 'nginx' } });
  expect(await standing('LISTENING')).toEqual(['DOWN', 'New: TCP 82 on all addresses (nginx)']);
  await IncidentService.round(new Date(now + 10 * MINUTE));
  expect(await messages()).toEqual([]);
  expect((await (await systemRepository(Incident)).find())[0]!.plannedUntil).not.toBeNull();
  await IncidentService.round(new Date(now + 70 * MINUTE));
  expect((await messages()).map(([kind, text]) => [kind, text.includes('TCP 82')])).toEqual([['DOWN', true]]);
}, 30_000);

const listen = (port: number): Promise<Server> => new Promise((resolve, reject) => {
  const server = createServer((socket) => socket.destroy());
  closing.push(() => server.close());
  server.once('error', reject).listen(port, OWN, () => resolve(server));
});

it('from outside: all ports once, then a port opened for a test is found within the hour, even if nothing inside knows it', async () => {
  const { userId, hostId, look, report, standing } = await world();
  const orders = await startOrderServer(process.env.FETCHER_SOCKET!, [service('/ports', PortsOrderSchema, (order, gone) => openPorts(order, (address) => address === OWN, gone))]);
  closing.push(() => orders.close());
  let now = Date.now() - 5 * 60 * MINUTE;
  // Of its own port, which is not one of the usual ones.
  const port = Number(testAddress('27').split(':')[1]);
  await listen(port);
  await report(now, { LISTENING: LISTENS, FIREWALL: RULES });
  await expect(HostService.lookFromOutside(hostId, ['198.51.100.200'], userId)).rejects.toThrow('does not belong');
  await HostService.lookFromOutside(hostId, [OWN], userId, new Date(now));
  await lookFromOutside(new Date(now));
  await look(new Date(now));
  expect(await standing('OUTSIDE')).toEqual(['UNKNOWN', expect.stringContaining('not all been tried')]);
  for (let i = 0; i < 140; i++) await lookFromOutside(new Date(now += 1_000));
  await look(new Date(now));
  expect(await standing('OUTSIDE')).toEqual(['UP', null]);
  const [row] = await HostStateService.list(hostId, 'OUTSIDE', userId);
  expect(Object.keys(row!.lines)).toContain(`TCP ${port} on ${OWN}`);
  expect(row!.remarks[`TCP ${port} on ${OWN}`]).toContain('No program here listens on it');
  const usual = await listen(8545);
  await report(now += 55 * MINUTE, { LISTENING: LISTENS, FIREWALL: RULES });
  await lookFromOutside(new Date(now));
  expect((await standing('OUTSIDE'))[0]).toBe('UP');
  await lookFromOutside(new Date(now += 6 * MINUTE));
  await look(new Date(now));
  expect(await standing('OUTSIDE')).toEqual(['DOWN', 'TCP 8545 is open from outside']);
  await new Promise((resolve) => { usual.close(resolve); });
  await report(now += 60 * MINUTE, { LISTENING: LISTENS, FIREWALL: RULES });
  await lookFromOutside(new Date(now));
  await look(new Date(now));
  await look(new Date(now + 1_000));
  expect(await standing('OUTSIDE')).toEqual(['UP', null]);
}, 90_000);

it('the rules of a provider: found by address, compared, and a refused token is told in the settings', async () => {
  const { userId, hostId, look, report, standing } = await world('198.51.100.7');
  let now = Date.now() - 60 * MINUTE;
  await report(now, {});
  await CloudService.add({ name: 'account', provider: 'DIGITALOCEAN', token: 'secret-token' }, userId);
  let ports = '443';
  let status = 200;
  const asked: string[] = [];
  const carry = (async ({ url, headers }: { url: string; headers: Record<string, string> }) => {
    asked.push(url);
    expect(headers.Authorization).toBe('Bearer secret-token');
    const isFirst = url.includes('page=1&');
    const body = url.includes('/firewalls') ? { firewalls: isFirst ? [] : [{ droplet_ids: [7], tags: [], inbound_rules: [{ protocol: 'tcp', ports, sources: { addresses: ['0.0.0.0/0', '::/0'] } }], outbound_rules: [] }], links: isFirst ? { pages: { next: 'x' } } : {} }
      : { droplets: [{ id: 7, name: 'd', tags: [], networks: { v4: [{ ip_address: '198.51.100.7', type: 'public' }], v6: [] } }], links: {} };
    return { failure: null, status, text: JSON.stringify(body) };
  }) as unknown as typeof fetchThroughFetcher;
  await CloudService.round(new Date(now), carry);
  expect(await CloudService.list()).toMatchObject([{ found: ['one'], machines: 1, problem: null }]);
  expect(asked).toHaveLength(3);
  await look(new Date(now));
  expect(await standing('CLOUD')).toEqual(['UP', null]);
  ports = '1-65535';
  await CloudService.round(new Date(now += MINUTE), carry);
  expect(asked).toHaveLength(3);
  await CloudService.round(new Date(now += 10 * MINUTE), carry);
  await look(new Date(now));
  expect(await standing('CLOUD')).toEqual(['DOWN', '1 new rule; 1 rule gone']);
  expect((await HostStateService.list(hostId, 'CLOUD', userId))[0]!.lines).toEqual({ 'In: TCP 1-65535 from everywhere': '' });
  status = 401;
  await CloudService.round(new Date(now += 11 * MINUTE), carry);
  expect(await CloudService.list()).toMatchObject([{ problem: 'DigitalOcean refuses the token for firewalls' }]);
}, 30_000);
