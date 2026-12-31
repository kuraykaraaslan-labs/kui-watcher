import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { expect, it } from 'vitest';
import * as beat from '@/app/api/facts/[watchId]/beat/route';
import * as incidentRoute from '@/app/api/incidents/[incidentId]/route';
import * as siteRoute from '@/app/api/sites/[siteId]/route';
import * as watches from '@/app/api/watches/route';
import * as watchRoute from '@/app/api/watches/[watchId]/route';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import ApiKeyService from '@/modules/api_key/api_key.service';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Event } from '@/modules/event/entities/Event';
import { FactWatchDTO } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import HostService from '@/modules/host/host.service';
import { ReportsDTO } from '@/modules/host/host.types';
import { tellWeek } from '@/modules/host/host.weekly';
import { Host } from '@/modules/host/entities/Host';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import { tellMorning } from '@/modules/overview/overview.morning';
import { PlaceCheck } from '@/modules/place/entities/PlaceCheck';
import { Place } from '@/modules/place/entities/Place';
import PlaceService from '@/modules/place/place.service';
import { AddSitesDTO, SiteDTO } from '@/modules/site/site.dto';
import SiteService from '@/modules/site/site.service';
import StatusPageService from '@/modules/status_page/status_page.service';
import { StatusPageDTO } from '@/modules/status_page/status_page.types';
import TransferService from '@/modules/transfer/transfer.service';
import { TransferSchema } from '@/modules/transfer/transfer.types';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO } from '@/modules/watch/watch.dto';
import { createAdmin } from './user';
import { add, watchOf } from './world';

type Context = { params: Promise<Record<string, string>> };
type Handler = (request: NextRequest, context: Context) => Promise<Response>;
const call = (handler: Handler, method: string, path: string, key: string, params: Record<string, string> = {}, body?: unknown) =>
  handler(new NextRequest(`http://panel.test${path}`, { method, headers: { 'x-forwarded-for': '10.0.0.1', authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });

/** A server that has reported once, with its own watches. */
async function server(userId: string, name: string, address: string, tags: string[], at = Date.now(), more: Record<string, unknown> = {}) {
  const { hostId } = await HostService.add({ name, tags }, userId, new Date(at));
  const time = new Date(at).toISOString();
  await HostService.receive(hostId, ReportsDTO.parse({ version: 1, agent: '0.1.0', now: time, reports: [{ at: time, upSince: '2026-01-01T00:00:00Z', values: { cpu: 1, 'disk:/': 40 }, items: [], hasRoot: true, about: { hostname: name, os: 'Debian 13', osId: 'debian', osVersion: '13', kernel: '6', machine: 'none', cpus: 1, memory: 1e9, addresses: [address] }, ...more }] }), address, new Date(at));
  return hostId;
}
const down = async (watchId: string, reason: 'TIMEOUT' | 'NOT_AGREED' | 'LIMIT' = 'TIMEOUT', at = new Date()) => (await systemDataSource()).transaction(async (manager) => {
  await manager.update(Watch, { watchId }, { watchState: 'DOWN', stateSince: at });
  await IncidentService.wentDown(manager, await manager.findOneByOrFail(Watch, { watchId }), { since: at, reason, detail: 'x' }, at);
});

it('a key sees nothing of a server, no secret of an address or a job, and what it changes is written down', async () => {
  const { userId } = await createAdmin();
  const { key } = await ApiKeyService.add({ name: 'Writer', scope: 'WRITE' }, userId);
  await server(userId, 'one', '198.51.100.7', []);
  const [own] = await (await systemRepository(Watch)).findBy({ watchKind: 'HOST' });
  const watchId = await add('https://shop.example/feed?token=secret-1');
  const list = await (await call(watches.GET, 'GET', '/api/watches', key)).json();
  expect(list.items.map(({ url }: { url: string }) => url)).toEqual(['https://shop.example/feed?hidden']);
  const at = (id: string) => ({ watchId: id });
  expect((await call(watchRoute.GET, 'GET', `/api/watches/${own!.watchId}`, key, at(own!.watchId))).status).toBe(403);
  expect((await call(watchRoute.DELETE, 'DELETE', `/api/watches/${own!.watchId}`, key, at(own!.watchId))).status).toBe(403);
  // Letters of either size are the same id.
  expect((await call(watchRoute.DELETE, 'DELETE', `/api/watches/${own!.watchId.toUpperCase()}`, key, at(own!.watchId))).status).toBe(403);
  expect((await call(siteRoute.DELETE, 'DELETE', `/api/sites/${own!.siteId}`, key, { siteId: own!.siteId })).status).toBe(403);
  expect(await (await systemRepository(Watch)).countBy({ watchKind: 'HOST' })).toBeGreaterThan(0);

  // Sent back as it was shown, the address stays what it is.
  const form = { name: 'Renamed', url: 'https://shop.example/feed?hidden', intervalSeconds: 60 };
  expect((await call(watchRoute.PUT, 'PUT', `/api/watches/${watchId}`, key, at(watchId), form)).status).toBe(200);
  expect(await watchOf(watchId)).toMatchObject({ name: 'Renamed', url: 'https://shop.example/feed?token=secret-1' });

  const job = await FactService.add(FactWatchDTO.parse({ watchKind: 'HEARTBEAT', name: 'Backup', siteName: 'Jobs', intervalSeconds: 3_600 }), userId);
  expect((await call(beat.GET, 'GET', `/api/facts/${job}/beat`, key, at(job))).status).toBe(403);
  const old = (await FactService.beatAddress(job)).split('/').at(-1)!;
  const fresh = (await FactService.renewBeat(job, userId)).split('/').at(-1)!;
  await expect(FactService.beat(old, 'done')).rejects.toThrow();
  await FactService.beat(fresh, 'done');

  const log = await (await systemRepository(AuditLog)).findBy({ action: 'API_KEY_USED' });
  expect(log.map(({ target, detail }) => [target, detail])).toEqual([['Writer', `PUT /api/watches/${watchId}`]]);
});

it('a key learns of an incident what failed, and not what stands beside the server; and leads no link of a status page elsewhere', async () => {
  const { userId } = await createAdmin();
  const { key } = await ApiKeyService.add({ name: 'Writer', scope: 'WRITE' }, userId);
  const hostId = await server(userId, 'one', '198.51.100.7', []);
  await (await systemRepository(Host)).update({ hostId }, { steps: 'Call the owner', notes: 'root is in the safe' });
  const [own] = await (await systemRepository(Watch)).findBy({ hostId });
  await down(own!.watchId);
  const [incident] = await (await systemRepository(Incident)).find();
  const { incidentId } = incident!;
  const seen = await (await call(incidentRoute.GET, 'GET', `/api/incidents/${incidentId}`, key, { incidentId })).text();
  expect(seen).toContain('"before":[]');
  expect(seen).not.toContain('safe');
  expect(JSON.stringify(await IncidentService.get(incidentId))).toContain('safe');

  const watchId = await add('https://shop.example/?key=secret-1');
  const page = (showsAddresses: boolean) => StatusPageDTO.parse({ title: 'Status', slug: 'main', isPublished: true, showsAddresses, showsCauses: false, items: [{ watchId, label: 'Shop' }] });
  const statusPageId = await StatusPageService.save(null, page(true), userId);
  const change = async () => (await call(watchRoute.PUT, 'PUT', `/api/watches/${watchId}`, key, { watchId }, { name: 'Up', url: 'https://evil.example/', intervalSeconds: 60 })).status;
  expect(await change()).toBe(403);
  expect((await StatusPageService.open('main'))!.items[0]!.address).toBe('https://shop.example/');
  // Names that do not exist push out no page that does.
  for (let i = 0; i < 300; i++) await StatusPageService.open(`no-${i}`);
  await (await systemRepository(Watch)).update({ watchId }, { name: 'x' });
  const first = StatusPageService.open('main');
  expect((await first)!.madeAt).toBe((await StatusPageService.open('main'))!.madeAt);
  await StatusPageService.save(statusPageId, page(false), userId);
  expect(await change()).toBe(200);
});

it('the name of a new site holds nothing of the query', async () => {
  const { userId } = await createAdmin();
  await SiteService.addMany(AddSitesDTO.parse({ addresses: 'https://a.example/x?key=secret-1\nhttps://a.example/x?key=secret-2\nhttps://a.example/x', tags: [] }), userId);
  const names = (await (await systemDataSource()).query('SELECT "name" FROM "site" ORDER BY 1') as { name: string }[]).map(({ name }) => name);
  expect(names).toEqual(['a.example/x', 'a.example/x 2', 'a.example/x 3']);
});

it('the summaries of a channel with tags are only about its sites and servers', async () => {
  // A Wednesday at ten, and the Monday before it.
  const now = Date.UTC(2030, 5, 12, 10);
  const monday = Date.UTC(2030, 5, 10, 10);
  const { userId } = await createAdmin();
  const channel = (name: string, tags: string[]) => ChannelService.add(ChannelDTO.parse({ name, channelKind: 'EMAIL', to: `${name}@example.com`, tags, isSlowed: false }), userId);
  await channel('all', []);
  await channel('red', ['red']);
  await channel('green', ['green']);
  const hosts = [await server(userId, 'host-red', '198.51.100.7', ['red'], monday - 3 * 86_400_000), await server(userId, 'host-blue', '198.51.100.8', ['blue'], monday - 3 * 86_400_000)];
  await tellWeek(new Date(monday));
  const told = async (kind: 'WEEKLY' | 'MORNING') => {
    const names = new Map((await (await systemRepository(Channel)).find()).map(({ channelId, name }) => [channelId, name]));
    return Object.fromEntries((await (await systemRepository(Delivery)).findBy({ deliveryKind: kind })).map(({ channelId, text, data }) => [names.get(channelId), ['host-red', 'host-blue', 'red-site', 'blue-site'].filter((word) => (text + JSON.stringify(data)).includes(word))]));
  };
  expect(await told('WEEKLY')).toEqual({ all: ['host-red', 'host-blue'], red: ['host-red'] });

  await (await systemDataSource()).query('UPDATE "watch" SET "watchState" = \'UP\', "stateSince" = $1', [new Date(monday)]);
  for (const colour of ['red', 'blue']) {
    const watchId = await add(`https://${colour}.example/`);
    await SiteService.change((await watchOf(watchId)).siteId, SiteDTO.parse({ name: `${colour}-site`, tags: [colour] }), userId);
    await down(watchId, 'TIMEOUT', new Date(now - 3_600_000));
  }
  await (await systemRepository(Event)).insert(hosts.map((hostId, i) => ({ hostId, eventKey: `e${i}`, at: new Date(now - 4 * 3_600_000), kind: 'LOGIN' as const, text: 'somebody', isNew: true })));
  await tellMorning(new Date(now));
  expect(await told('MORNING')).toEqual({ all: ['host-red', 'host-blue', 'red-site', 'blue-site'], red: ['host-red', 'red-site'] });
}, 30_000);

it('an import refuses a ring over many, also with what is here already, and there is one at a time', async () => {
  const { userId } = await createAdmin();
  const watch = (name: string, dependsOn: string | null) => ({ id: name, site: 'Ring', watchKind: 'HTTP', url: `https://${name}.example/`, isPaused: false, dependsOn, channels: null, beatSecret: null, settings: { ...WatchSettingsDTO.parse({ name, url: `https://${name}.example/`, intervalSeconds: 60 }) } });
  const file = (rows: unknown[]) => TransferSchema.parse({ kind: 'kui-watcher', version: 1, exportedAt: new Date().toISOString(), sites: [], watches: rows });
  const line = Array.from({ length: 60 }, (_, i) => watch(`w${i}`, i === 59 ? 'w0' : `w${i + 1}`));
  await expect(TransferService.import(file(line), userId)).rejects.toThrow();
  expect(await (await systemRepository(Watch)).count()).toBe(0);
  const straight = file(line.map((row, i) => (i === 59 ? { ...row, dependsOn: null } : row)));
  const both = await Promise.allSettled([TransferService.import(straight, userId), TransferService.import(straight, userId)]);
  expect(both.some(({ status }) => status === 'fulfilled')).toBe(true);
  expect(await (await systemRepository(Watch)).count()).toBe(60);
}, 30_000);

it('text with NUL, half characters and wild times does not stop a report', async () => {
  const { userId } = await createAdmin();
  const now = Date.now();
  const hostId = await server(userId, 'one', '198.51.100.7', [], now - 120_000);
  const time = new Date(now).toISOString();
  const body = JSON.parse(`{"version":1,"agent":"0.1.0","now":"${time}","reports":[{"at":"${time}","upSince":"2999-01-01T00:00:00Z","values":{"cpu":1},"hasRoot":true,"items":[{"kind":"redis","name":"a\\\\u0000b","problem":"half \\ud83d","values":{},"info":{}}]}]}`);
  await HostService.receive(hostId, ReportsDTO.parse(body), '198.51.100.7', new Date(now));
  const host = await (await systemRepository(Host)).findOneByOrFail({ hostId });
  expect(host.latest!.items![0]).toMatchObject({ name: 'a\\u0000b', problem: 'half \ufffd' });
  expect(host.upSince!.getTime()).toBeLessThanOrEqual(now);
  for (const { at } of await (await systemRepository(Event)).find()) expect(at.getTime()).toBeLessThanOrEqual(now);
});

it('an incident that was told takes in only what it explains', async () => {
  const { userId } = await createAdmin();
  const hostId = await server(userId, 'one', '198.51.100.7', []);
  const mine = await (await systemRepository(Watch)).findBy({ hostId });
  await down(mine.find(({ health }) => health!.topic !== 'REPORTS')!.watchId, 'LIMIT');
  await (await systemDataSource()).query('UPDATE "incident" SET "announcedAt" = now()');
  const site = await add('https://shop.example/');
  await (await systemRepository(Watch)).update({ watchId: site }, { serverAddress: '198.51.100.7' });
  await down(site);
  // A full disk that everybody knows of does not hide a site that goes down.
  expect(await (await systemRepository(Incident)).count()).toBe(2);
});

it('a place whose token was taken away gets no more work, also while it waits', async () => {
  const { userId } = await createAdmin();
  const { placeId } = await PlaceService.add('Far away', userId);
  const place = await (await systemRepository(Place)).findOneByOrFail({ placeId });
  const watchId = await add('https://shop.example/');
  await PlaceService.renew(placeId, userId);
  await (await systemRepository(PlaceCheck)).insert({ placeCheckId: randomUUID(), placeId, watchId, askedAt: new Date() });
  const take = PlaceService as unknown as { take: (id: string, tokenHash: string, now: Date) => Promise<unknown[]> };
  expect(await take.take(placeId, place.tokenHash, new Date())).toEqual([]);
  const { tokenHash } = await (await systemRepository(Place)).findOneByOrFail({ placeId });
  expect(await take.take(placeId, tokenHash, new Date())).toHaveLength(1);
});
