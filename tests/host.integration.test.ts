import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { NextRequest } from 'next/server';
import { expect, it } from 'vitest';
import { POST as reportRoute } from '@/app/api/agent/report/route';
import { GET as listHosts } from '@/app/api/hosts/route';
import { GET as valuesRoute } from '@/app/api/hosts/[hostId]/values/route';
import { systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { Host } from '@/modules/host/entities/Host';
import { HostReport } from '@/modules/host/entities/HostReport';
import { HostSummary } from '@/modules/host/entities/HostSummary';
import HostService from '@/modules/host/host.service';
import { HostWatchDTO, ReportsDTO } from '@/modules/host/host.types';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import TransferService from '@/modules/transfer/transfer.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import { testAddress } from './integration-env';
import { createAdmin } from './user';
import { add, closing, serve, startFetcher, watchOf } from './world';

const MINUTE = 60_000;
type Shape = { values?: Record<string, number>; items?: { kind: string; name: string; problem?: string | null; values?: Record<string, number>; info?: Record<string, string> }[]; units?: Record<string, [string, number, number | null]>; upSince?: string; hasRoot?: boolean };
const reportAt = (at: Date, { items = [], values = {}, ...more }: Shape = {}) => ({ at: at.toISOString(), upSince: '2026-01-01T00:00:00Z', values: { cpu: 5, mem: 40, 'disk:/': 50, ...values }, hasRoot: true, items: items.map((item) => ({ problem: null, values: {}, info: {}, ...item })), ...more, about: { hostname: 'one', os: 'Debian 13', osId: 'debian', osVersion: '13', kernel: '6', machine: 'none', cpus: 2, memory: 1e9, addresses: ['203.0.113.7'] } });
const send = (hostId: string, now: Date, reports: object[]) => HostService.receive(hostId, ReportsDTO.parse({ version: 1, agent: '0.1.0', now: now.toISOString(), reports }), '198.51.100.1', now);
const incidents = async () => (await systemRepository(Incident)).find({ relations: { watches: true }, order: { openedAt: 'ASC' } });
const messages = async () => (await (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } })).map(({ deliveryKind, subject }) => [deliveryKind, subject]);
const watchFor = async (hostId: string, topic: string) => (await (await systemRepository(Watch)).findBy({ hostId })).find(({ health }) => health!.topic === topic)!;
const stateOf = async (hostId: string, topic: string) => (await watchFor(hostId, topic)).watchState;

async function world() {
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  await CheckService.keepDays();
  const { hostId, token } = await HostService.add({ name: 'one', tags: [] }, userId);
  const keeper = new WatchKeeper(new AbortController().signal);
  const look = async (now: Date): Promise<void> => { for (let i = 0; i < 3; i++) await keeper.round(now); await keeper.settled(); };
  const minute = async (now: Date, shape: Shape = {}): Promise<void> => { await send(hostId, now, [reportAt(now, shape)]); await look(now); };
  return { userId, hostId, token, look, minute };
}

it('a disk that fills up is told before it is full, and what every server has is watched by itself', async () => {
  const { hostId, minute } = await world();
  const begin = Date.now() - 60 * MINUTE;
  let told: number | null = null;
  for (let i = 0; i < 40 && told === null; i++) {
    // From 60 on, two percent a minute.
    const used = 60 + 2 * Math.max(0, i - 5);
    await minute(new Date(begin + i * MINUTE), { values: { 'disk:/': used }, units: { app: ['running', 0, 10] } });
    if (await stateOf(hostId, 'DISKS') === 'DOWN') told = used;
  }
  expect(told).toBeGreaterThanOrEqual(75);
  expect(told).toBeLessThan(85);
  expect((await (await systemRepository(Watch)).findBy({ hostId })).map(({ name }) => name).sort()).toEqual(['Disks', 'Is it there?', 'Load', 'Memory', 'Services']);
  await IncidentService.round(new Date(Date.now() + 10_000));
  expect(await messages()).toEqual([['DOWN', 'one is in trouble']]);
}, 30_000);

it('a stopped service, a full PostgreSQL, a silent peer and a stopped tunnel: each after two reports', async () => {
  const { userId, hostId, minute } = await world();
  const well: Shape = { units: { app: ['running', 0, 10], db: ['running', 0, 10] }, items: [{ kind: 'postgresql', name: '5432', values: { connectionsPercent: 20 } }, { kind: 'peer', name: 'wg0 AbCd1234', values: { handshake: 60 } }, { kind: 'openvpn', name: 'server', values: { clients: 2 } }] };
  let now = Date.now() - 10 * MINUTE;
  await minute(new Date(now), well);
  const { offers, units } = await HostService.get(hostId);
  expect([offers.map(({ topic }) => topic), units]).toEqual([['service postgresql 5432', 'service peer wg0 AbCd1234', 'service openvpn server'], ['app', 'db']]);
  await expect(HostService.choose(hostId, ['unit nobody-has-this'], userId)).rejects.toThrow('does not report');
  const chosen = [...offers.map(({ topic }) => topic), 'unit app'];
  await HostService.choose(hostId, chosen, userId, new Date(now));
  await minute(new Date(now += MINUTE), well);
  expect(await Promise.all(chosen.map((topic) => stateOf(hostId, topic)))).toEqual(['UP', 'UP', 'UP', 'UP']);
  const broken: Shape = { units: { app: ['inactive', 0, null], db: ['running', 0, 10] }, items: [{ kind: 'postgresql', name: '5432', problem: 'sorry, too many clients already' }, { kind: 'peer', name: 'wg0 AbCd1234', values: { handshake: 300 } }, { kind: 'openvpn', name: 'server', problem: 'It does not run' }] };
  await minute(new Date(now += MINUTE), broken);
  expect(await stateOf(hostId, 'unit app')).toBe('SUSPECT');
  // The agent reports again after 20 seconds when something changed.
  await minute(new Date(now += 20_000), broken);
  expect(await Promise.all(chosen.map((topic) => stateOf(hostId, topic)))).toEqual(['DOWN', 'DOWN', 'DOWN', 'DOWN']);
  await IncidentService.round(new Date(Date.now() + 10_000));
  const [incident] = await incidents();
  expect(incident!.watches.map(({ watchName, detail }) => `${watchName}: ${detail}`).sort()).toEqual(['OpenVPN server: It does not run', 'PostgreSQL 5432: sorry, too many clients already', 'WireGuard peer wg0 AbCd1234: Last greeting: 5 minutes', 'app: It is "inactive"']);
  for (let i = 0; i < 2; i++) await minute(new Date(now += MINUTE), well);
  // By name, because the first one was sent with a clock ahead.
  expect((await messages()).sort()).toEqual([['DOWN', 'one is in trouble'], ['UP', 'one is well again']]);
  // What the owner deletes does not come back by itself.
  await (await systemRepository(Watch)).delete({ watchId: (await watchFor(hostId, 'MEMORY')).watchId });
  await minute(new Date(now += MINUTE), well);
  expect((await HostService.get(hostId)).offers.map(({ topic }) => topic)).toEqual(['MEMORY']);
  // Own limits count from the next report on, and nothing of a server is in the exported file.
  await HostService.change((await watchFor(hostId, 'service postgresql 5432')).watchId, HostWatchDTO.parse({ name: 'Database', limits: { connectionsPercent: { warn: 10, bad: '' } } }), userId);
  await minute(new Date(now += MINUTE), well);
  expect(await watchFor(hostId, 'service postgresql 5432')).toMatchObject({ name: 'Database', watchState: 'SLOW', lastDetail: 'Connections in use: 20%' });
  expect((await messages()).filter(([kind]) => kind === 'ATTENTION')).toEqual([['ATTENTION', 'one needs attention: Database']]);
  expect((await TransferService.export(false, userId)).watches).toEqual([]);
}, 30_000);

it('a server without a network for 15 minutes, with a site on it: one message, and no gap afterwards', async () => {
  const { hostId, look } = await world();
  await startFetcher(['21']);
  let isBroken = false;
  const site = await add(await serve('21', (request, response) => { if (isBroken) request.socket.destroy(); else response.end('x'); }), { intervalSeconds: 86_400 });
  await look(new Date());
  await (await systemRepository(Watch)).update({ watchId: site }, { serverAddress: '198.51.100.1' });
  const begin = Date.now() - 20 * MINUTE;
  for (let i = 0; i < 3; i++) { await send(hostId, new Date(begin + i * MINUTE), [reportAt(new Date(begin + i * MINUTE))]); await look(new Date(begin + i * MINUTE)); }
  const lastSeen = begin + 2 * MINUTE;
  await look(new Date(lastSeen + 2 * MINUTE));
  expect(await stateOf(hostId, 'REPORTS')).toBe('UP');
  await look(new Date(lastSeen + 182_000));
  expect(await watchFor(hostId, 'REPORTS')).toMatchObject({ watchState: 'DOWN', lastReason: 'SILENT', stateSince: new Date(lastSeen) });
  await look(new Date(lastSeen + 200_000));
  expect(await watchFor(hostId, 'DISKS')).toMatchObject({ watchState: 'UP', isMeasured: false });
  await IncidentService.round(new Date(Date.now() + 40_000));
  // The site on it fails later than the server fell silent: it joins, and nobody is told twice.
  isBroken = true;
  await (await systemRepository(Watch)).update({ watchId: site }, { watchState: 'SUSPECT', streak: 2, stateSince: new Date(lastSeen + 60_000), nextCheckAt: new Date() });
  await look(new Date());
  expect((await watchOf(site)).watchState).toBe('DOWN');
  await IncidentService.round(new Date(Date.now() + 40_000));
  expect((await incidents()).map(({ watches }) => watches.length)).toEqual([2]);
  expect(await messages()).toEqual([['DOWN', 'one is down']]);
  // Back: the newest first, then what it kept.
  const back = new Date(lastSeen + 15 * MINUTE);
  await send(hostId, back, [reportAt(back)]);
  await look(back);
  expect(await stateOf(hostId, 'REPORTS')).toBe('DOWN');
  await send(hostId, new Date(back.getTime() + 1_000), Array.from({ length: 14 }, (_, i) => { const { at, values, upSince } = reportAt(new Date(lastSeen + (i + 1) * MINUTE)); return { at, values, upSince }; }));
  await look(new Date(back.getTime() + 6_000));
  expect(await stateOf(hostId, 'REPORTS')).toBe('UP');
  expect((await incidents())[0]!.watches.find(({ watchName }) => watchName === 'Is it there?')!.detail).toContain('only had no way to the watcher');
  const times = (await (await systemRepository(HostReport)).find({ where: { hostId }, order: { at: 'ASC' } })).map(({ at }) => at.getTime());
  expect(times.slice(1).map((at, i) => at - times[i]!)).toEqual(Array.from({ length: 17 }, () => MINUTE));
  const { courses, incidents: marks } = await HostService.courses(hostId, 'DISKS', 'day');
  expect(courses[0]!.points.every(({ value }) => value === 50)).toBe(true);
  expect(marks).toEqual([]);
}, 60_000);

it('restarted, or only the agent stood: it says so. Our own absence is nobody\'s fault', async () => {
  const { hostId, look } = await world();
  await startFetcher([]);
  const begin = Date.now() - 30 * MINUTE;
  await send(hostId, new Date(begin), [reportAt(new Date(begin))]);
  await look(new Date(begin));
  // The worker comes back after ten minutes: nobody can say who was silent.
  await look(new Date(begin + 10 * MINUTE));
  expect(await watchFor(hostId, 'REPORTS')).toMatchObject({ watchState: 'UP', isMeasured: false, lastReason: 'WATCHER_AWAY' });
  await look(new Date(begin + 11 * MINUTE + 1_000));
  expect(await stateOf(hostId, 'REPORTS')).toBe('DOWN');
  const back = new Date(begin + 15 * MINUTE);
  await send(hostId, back, [reportAt(back, { upSince: new Date(begin + 14 * MINUTE).toISOString() })]);
  await look(new Date(back.getTime() + 6_000));
  expect((await incidents())[0]!.watches[0]!.detail).toContain('It was off or started again');
  await look(new Date(back.getTime() + 182_000));
  expect(await stateOf(hostId, 'REPORTS')).toBe('DOWN');
  const again = new Date(back.getTime() + 10 * MINUTE);
  await send(hostId, again, [reportAt(again)]);
  await look(new Date(again.getTime() + 6_000));
  expect((await incidents())[1]!.watches[0]!.detail).toBe('It ran all the time, but its agent did not.');
}, 60_000);

it('a token writes for its own server and reads nothing; clocks may be wrong; days are summed up', async () => {
  const { userId, hostId, token } = await world();
  const other = await HostService.add({ name: 'two', tags: [] }, userId);
  const call = (body: string, auth: string | null = token) => reportRoute(new NextRequest('https://panel.example.com/api/agent/report', { method: 'POST', body, headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), 'x-forwarded-for': '198.51.100.9' } }));
  const now = new Date();
  // Its clock is an hour behind; what it says about another server is not even read.
  const theirs = new Date(now.getTime() - 60 * MINUTE);
  const body = JSON.stringify({ version: 1, agent: '0.1.0', hostId: other.hostId, now: theirs.toISOString(), reports: [{ ...reportAt(theirs, { units: { 'a\u0000b': ['running', 0, null] } }), hostId: other.hostId }] });
  const answer = await call(body);
  expect([answer.status, await answer.json()]).toEqual([200, { received: true }]);
  const hosts = await systemRepository(Host);
  expect(Math.abs(Date.parse((await hosts.findOneByOrFail({ hostId })).latest!.at) - now.getTime())).toBeLessThan(5_000);
  expect(await hosts.findOneByOrFail({ hostId: other.hostId })).toMatchObject({ seenAt: null, latest: null });
  expect(await Promise.all([call(body, null), call(body, 'x'.repeat(43)), call('no json'), call(JSON.stringify({ version: 1 })), call(`"${'x'.repeat(1_100_000)}"`)]).then((all) => all.map(({ status }) => status))).toEqual([401, 401, 400, 400, 413]);
  const asAgent = { headers: { Authorization: `Bearer ${token}` } };
  expect((await listHosts(new NextRequest('https://panel.example.com/api/hosts', asAgent))).status).toBe(401);
  expect((await valuesRoute(new NextRequest(`https://panel.example.com/api/hosts/${hostId}/values?topic=LOAD`, asAgent), { params: Promise.resolve({ hostId }) })).status).toBe(401);
  await HostService.renew(hostId, userId);
  expect((await call(body)).status).toBe(401);
  // Too old, or from the future: not taken.
  await send(hostId, now, [reportAt(new Date(now.getTime() - 27 * 60 * MINUTE)), reportAt(new Date(now.getTime() + 5 * MINUTE))]);
  expect(await (await systemRepository(HostReport)).countBy({ hostId })).toBe(1);
  await send(hostId, now, [reportAt(new Date(now.getTime() - 5_000), { values: { cpu: 15 } })]);
  await HostService.summarize();
  const [day] = await (await systemRepository(HostSummary)).findBy({ hostId, unit: 'DAY' });
  expect([day!.values.mem, (await HostService.courses(hostId, 'LOAD', 'year')).courses.find(({ short }) => short === 'cpu')!.points.length]).toEqual([[40, 40, 40], 1]);
  await HostService.remove(hostId, userId);
  expect(await (await systemRepository(Watch)).countBy({ hostId })).toBe(0);
});

it('the agent itself: reports, keeps what it could not send, and sends it later', async () => {
  const { hostId, token } = await world();
  const [host, port] = testAddress('28').split(':') as [string, string];
  const open = async (): Promise<Server> => {
    const server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => parts.push(part)).on('end', () => {
        void reportRoute(new NextRequest(`http://${host}:${port}${request.url}`, { method: 'POST', headers: request.headers as Record<string, string>, body: Buffer.concat(parts) })).then(async (answer) => { response.writeHead(answer.status).end(await answer.text()); });
      });
    });
    closing.push(() => { server.closeAllConnections(); server.close(); });
    await new Promise<void>((resolve) => { server.listen(Number(port), host, resolve); });
    return server;
  };
  const folder = mkdtempSync(path.join(tmpdir(), 'kui-agent-'));
  writeFileSync(path.join(folder, 'config.json'), JSON.stringify({ panel: `http://${host}:${port}`, token, every: 1, again: 1 }));
  const first = await open();
  const agent = spawn('python3', ['-I', 'agent/agent.py', 'run'], { env: { ...process.env, KUI_AGENT_CONFIG: path.join(folder, 'config.json'), KUI_AGENT_FACTS: path.join(folder, 'root.json'), STATE_DIRECTORY: folder }, stdio: 'ignore' });
  closing.push(() => agent.kill('SIGKILL'));
  const reports = await systemRepository(HostReport);
  const count = () => reports.countBy({ hostId });
  await expect.poll(count, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  first.closeAllConnections();
  await new Promise((resolve) => { first.close(resolve); });
  const before = await count();
  await new Promise((resolve) => { setTimeout(resolve, 6_000); });
  expect(await count()).toBe(before);
  await open();
  await expect.poll(count, { timeout: 30_000 }).toBeGreaterThanOrEqual(before + 3);
  const { latest, about } = await (await systemRepository(Host)).findOneByOrFail({ hostId });
  expect(latest!.values).toMatchObject({ mem: expect.any(Number), load: expect.any(Number) });
  expect(about!.cpus).toBeGreaterThan(0);
  expect(await stateOf(hostId, 'REPORTS')).toBe('NEW');
}, 120_000);
