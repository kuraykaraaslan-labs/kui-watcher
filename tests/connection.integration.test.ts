import { createHmac, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { expect, it } from 'vitest';
import * as apiKeys from '@/app/api/api-keys/route';
import * as exported from '@/app/api/export/route';
import * as imported from '@/app/api/import/route';
import * as sites from '@/app/api/sites/route';
import * as watches from '@/app/api/watches/route';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import ApiKeyService from '@/modules/api_key/api_key.service';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import DeployerService from '@/modules/deployer/deployer.service';
import { DeployerDTO, type DeployerAnswer } from '@/modules/deployer/deployer.types';
import { FactWatchDTO } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import { Incident } from '@/modules/incident/entities/Incident';
import { PageWatchDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import { AddSitesDTO } from '@/modules/site/site.dto';
import SiteService from '@/modules/site/site.service';
import { SourceWatchDTO } from '@/modules/source/source.dto';
import SourceService from '@/modules/source/source.service';
import TransferService from '@/modules/transfer/transfer.service';
import { TransferSchema, type TransferFile } from '@/modules/transfer/transfer.types';
import { User } from '@/modules/user/entities/User';
import UserSessionService from '@/modules/user_session/user_session.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKindEnum } from '@/modules/watch/watch.types';
import WatchService from '@/modules/watch/watch.service';
import { createAdmin } from './user';
import { startMailServer } from './mail-server';
import { add, serve, startFetcher, startWorker, watchOf } from './world';

type Handler = (request: NextRequest) => Promise<Response>;
const call = (handler: Handler, method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  handler(new NextRequest(`http://panel.test${path}`, { method, headers: { 'x-forwarded-for': '10.0.0.1', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }));

it('a key opens what it is for, and nothing after it is deleted or its owner is no administrator', async () => {
  const { userId } = await createAdmin();
  const [reader, writer] = [await ApiKeyService.add({ name: 'Reader', scope: 'READ' }, userId), await ApiKeyService.add({ name: 'Writer', scope: 'WRITE' }, userId)];
  const { accessToken } = await UserSessionService.create(userId);
  const as = (key: string, more = {}) => ({ authorization: `Bearer ${key}`, ...more });
  const list = async (headers: Record<string, string>) => (await call(watches.GET, 'GET', '/api/watches', headers)).status;
  const make = async (key: string, name: string) => (await call(sites.POST, 'POST', '/api/sites', as(key), { addresses: name })).status;
  expect([await list({}), await list(as(reader.key)), await list(as(writer.key)), await list(as(`kw_${'x'.repeat(43)}`))]).toEqual([401, 200, 200, 401]);
  // A cookie does not help a key that is wrong or too weak.
  expect(await list(as('nonsense', { cookie: `accessToken=${accessToken}` }))).toBe(401);
  expect([await make(reader.key, 'a.example'), await make(writer.key, 'b.example')]).toEqual([403, 201]);
  expect((await call(apiKeys.POST, 'POST', '/api/api-keys', as(writer.key), { name: 'Another' })).status).toBe(403);
  expect((await call(apiKeys.GET, 'GET', '/api/api-keys', { cookie: `accessToken=${accessToken}` })).status).toBe(200);
  expect(JSON.stringify(await systemRepository(Watch).then((rows) => rows.query('SELECT * FROM "api_key"')))).not.toContain(reader.key);
  expect((await ApiKeyService.list()).map(({ name, lastUsedAt }) => [name, lastUsedAt !== null])).toEqual([['Reader', true], ['Writer', true]]);
  await ApiKeyService.remove(reader.apiKeyId, userId);
  expect(await list(as(reader.key))).toBe(401);
  await (await systemRepository(User)).update({ userId }, { userRole: 'USER' });
  expect(await list(as(writer.key))).toBe(401);
});

const SECRET = 'header-value-that-stays-here';
/** One of every kind, with everything that can be set. */
async function everyKind() {
  const { userId } = await createAdmin();
  const { channelId } = await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  await SiteService.addMany(AddSitesDTO.parse({ addresses: 'https://empty.example The empty one', tags: ['own', 'small'] }), userId);
  const parent = await FactService.add(FactWatchDTO.parse({ watchKind: 'TCP', name: 'Port', siteName: 'Server', host: 'db.example', port: 5432, greeting: 'hi', channelIds: [channelId] }), userId);
  const http = await add('https://a.example/x?y=1', { name: 'Shop', method: 'POST', followRedirects: false, expectedStatus: '200, 401', mustContain: 'ok', mustNotContain: 'error', slowMs: null, headers: [{ name: 'X-Key', value: SECRET }], dependsOnId: parent, channelIds: [], rhythm: 'TIMES', schedule: '*/5 8-18 * * 1-5', timeZone: 'Europe/Istanbul' });
  await FactService.add(FactWatchDTO.parse({ watchKind: 'HEARTBEAT', name: 'Backup', siteName: 'Server', intervalSeconds: 3_600, graceSeconds: 600, dependsOnId: http }), userId);
  await FactService.add(FactWatchDTO.parse({ watchKind: 'DNS', name: 'Mail', host: 'a.example', recordType: 'MX', expected: '10 mx.a.example', isExact: true }), userId);
  await FactService.add(FactWatchDTO.parse({ watchKind: 'CERTIFICATE', name: 'Certificate', host: 'a.example', intervalSeconds: 21_600 }), userId);
  await FactService.add(FactWatchDTO.parse({ watchKind: 'DOMAIN', name: 'Name', host: 'a.example', intervalSeconds: 86_400 }), userId);
  await FactService.add(FactWatchDTO.parse({ watchKind: 'MAIL', name: 'Trust', host: 'a.example', selectors: 'one two', expected: '192.0.2.7', intervalSeconds: 21_600 }), userId);
  const page = await PageService.add(PageWatchDTO.parse({ name: 'News', siteName: 'Others', url: 'https://b.example/', parts: 'main', leaveOut: '.ad', ignore: '\\d+ views', rule: 'CONTAINS', ruleText: 'tea', tell: 'DAILY', respectRobots: false, intervalSeconds: 3_600, browser: { waitFor: '#x', clickAway: '', region: 'main', tolerance: 5 } }), userId);
  await SourceService.add(SourceWatchDTO.parse({ watchKind: 'FEED', name: 'Feed', url: 'https://b.example/feed', only: 'tea\ncoffee', without: 'milk' }), userId);
  await SourceService.add(SourceWatchDTO.parse({ watchKind: 'SITEMAP', name: 'Map', url: 'https://b.example/sitemap.xml' }), userId);
  await SourceService.add(SourceWatchDTO.parse({ watchKind: 'VALUE', name: 'Price', url: 'https://b.example/p.json', path: 'items[0].price', alarm: 'BELOW', limit: '9.5' }), userId);
  await SourceService.add(SourceWatchDTO.parse({ watchKind: 'FILE', name: 'Script', url: 'https://b.example/x.sh', tell: 'WEEKLY' }), userId);
  await SourceService.add(SourceWatchDTO.parse({ watchKind: 'RELEASE', name: 'Version', project: 'owner/name', level: 'MINOR', hasPreReleases: true }), userId);
  await WatchService.setPaused(page, true, userId);
  return { userId, parent, http };
}
/** The ids are new in every installation; the order may differ. */
const comparable = ({ sites: names, watches: list }: TransferFile) => {
  const titles = new Map(list.map(({ id, site, settings }) => [id, `${site}, ${String(settings.name)}`]));
  return { sites: names, watches: list.map(({ id, dependsOn, ...rest }) => ({ ...rest, title: titles.get(id), dependsOn: dependsOn && titles.get(dependsOn) })).sort((a, b) => a.title!.localeCompare(b.title!)) };
};
const empty = async () => { await (await systemDataSource()).query('TRUNCATE "site" CASCADE'); };

it('the exported file rebuilds all watches on an empty installation', async () => {
  const { userId } = await everyKind();
  const before = await TransferService.export(true, userId);
  expect(new Set(before.watches.map(({ watchKind }) => watchKind)).size).toBe(WatchKindEnum.options.length - 1);
  const file = TransferSchema.parse(JSON.parse(JSON.stringify(before)));
  await empty();
  const result = await TransferService.import(file, userId);
  expect(result).toEqual({ added: before.watches.length, skipped: [], needHeaders: [], newJobs: [], missingChannels: [] });
  expect(comparable(await TransferService.export(true, userId))).toEqual(comparable(before));
  // The job goes on calling the same address.
  const job = await (await systemRepository(Watch)).findOneByOrFail({ watchKind: 'HEARTBEAT' });
  expect(FactService.beatSecretOf(job)).toBe(before.watches.find(({ watchKind }) => watchKind === 'HEARTBEAT')!.beatSecret);
  // Once more: nothing is added twice.
  expect(await TransferService.import(file, userId)).toMatchObject({ added: 0, skipped: expect.objectContaining({ length: before.watches.length }) });
});

it('without secrets the file holds none, and what lacks them is paused and named', async () => {
  const { userId } = await everyKind();
  const { key } = await ApiKeyService.add({ name: 'Script', scope: 'WRITE' }, userId);
  // A key gets no secrets, whatever it asks for.
  const text = await (await call(exported.GET, 'GET', '/api/export?secrets=yes', { authorization: `Bearer ${key}` })).text();
  expect(text).not.toContain(SECRET);
  const file = JSON.parse(text) as TransferFile;
  expect(file.watches.every(({ beatSecret }) => beatSecret === null)).toBe(true);
  await empty();
  await (await systemDataSource()).query('TRUNCATE "channel" CASCADE');
  const wrong = structuredClone(file);
  wrong.watches.at(-1)!.settings.intervalSeconds = 1;
  const refused = await call(imported.POST, 'POST', '/api/import', { authorization: `Bearer ${key}` }, wrong);
  expect([refused.status, JSON.stringify(await refused.json())]).toEqual([400, expect.stringContaining('Nothing was imported')]);
  expect(await (await systemRepository(Watch)).count()).toBe(0);
  const done = await call(imported.POST, 'POST', '/api/import', { authorization: `Bearer ${key}` }, file);
  expect([done.status, await done.json()]).toEqual([201, { added: file.watches.length, skipped: [], needHeaders: [{ title: expect.stringContaining('Shop'), headers: ['X-Key'] }], newJobs: ['Server, Backup'], missingChannels: ['Mail'] }]);
  const rows = await systemRepository(Watch);
  expect(await rows.findOneByOrFail({ name: 'Shop' })).toMatchObject({ isPaused: true, nextCheckAt: null, headerNames: ['X-Key'], channelIds: [] });
  expect(await rows.findOneByOrFail({ name: 'Port' })).toMatchObject({ channelIds: null });
  // Two that wait for each other cannot be built.
  await empty();
  const [first, second] = [file.watches.find(({ settings }) => settings.name === 'Port')!, file.watches.find(({ settings }) => settings.name === 'Shop')!];
  await expect(TransferService.import(TransferSchema.parse({ ...file, watches: [{ ...first, dependsOn: second.id }, { ...second, dependsOn: first.id }] }), userId)).rejects.toMatchObject({ statusCode: 400 });
  expect(await rows.count()).toBe(0);
});

it('kui-deployer: a new domain is watched after one click, a deployment is no incident, and the next failure names it', async () => {
  const mails = await startMailServer();
  const token = randomUUID();
  const known: DeployerAnswer = { domains: [{ name: '127.0.0.1', project: 'shop' }], deployments: [] };
  const asked: (string | undefined)[] = [];
  const list = await serve('22', (request, response) => { asked.push(request.headers.authorization); response.writeHead(request.headers.authorization === `Bearer ${token}` ? 200 : 401); response.end(JSON.stringify(known)); });
  let isBroken = false;
  const address = await serve('21', (request, response) => { if (isBroken) request.socket.destroy(); else response.end('x'); });
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  const deployerId = await DeployerService.add(DeployerDTO.parse({ url: `${list}/list`, token }), userId);
  expect(JSON.stringify(await (await systemDataSource()).query('SELECT * FROM "deployer"'))).not.toContain(token);
  await startFetcher(['21', '22']);
  await startWorker();
  await expect.poll(async () => (await DeployerService.list())[0]!.offered, { timeout: 10_000 }).toEqual([{ name: '127.0.0.1', project: 'shop' }]);
  await DeployerService.hide(deployerId, { domain: '127.0.0.1', isHidden: true });
  expect((await DeployerService.list())[0]).toMatchObject({ offered: [], hidden: ['127.0.0.1'] });
  await DeployerService.hide(deployerId, { domain: '127.0.0.1', isHidden: false });
  // The click of the panel sends the address like this.
  await SiteService.addMany(AddSitesDTO.parse({ addresses: address, intervalSeconds: 30 }), userId);
  expect((await DeployerService.list())[0]).toMatchObject({ offered: [], problem: null });
  const { watchId } = await (await systemRepository(Watch)).findOneByOrFail({ host: '127.0.0.1' });
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('UP');

  // The worker hears of the deployment only because it asks when something failed.
  known.deployments = [{ project: 'shop', number: 41, status: 'RUNNING', commit: 'abc1234def', message: 'Fix the <cart>', startedAt: new Date().toISOString(), finishedAt: null }];
  isBroken = true;
  await WatchService.checkNow(watchId);
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 40_000, interval: 250 }).toBe('DOWN');
  await new Promise((resolve) => setTimeout(resolve, 17_000));
  expect(mails).toHaveLength(0);
  const incidents = async () => (await systemRepository(Incident)).find({ order: { openedAt: 'ASC' } });
  expect((await incidents())[0]).toMatchObject({ announcedAt: null, closedAt: null, deployment: { number: 41, status: 'RUNNING' } });
  isBroken = false;
  known.deployments = [{ ...known.deployments[0]!, status: 'READY', finishedAt: new Date().toISOString() }];
  await expect.poll(async () => (await incidents())[0]!.closedAt, { timeout: 15_000 }).not.toBeNull();
  expect(mails).toHaveLength(0);

  // A minute later it fails for good.
  known.deployments = [{ ...known.deployments[0]!, finishedAt: new Date(Date.now() - 60_000).toISOString(), startedAt: new Date(Date.now() - 90_000).toISOString() }];
  isBroken = true;
  await WatchService.checkNow(watchId);
  await expect.poll(() => mails.length, { timeout: 60_000, interval: 250 }).toBe(1);
  expect(mails[0]!.text).toMatch(/Deployment 41 of shop \(abc1234, Fix the <cart>\), finished .* before the first failure\./);
  expect(asked.every((header) => header === `Bearer ${token}`)).toBe(true);
}, 170_000);

it('without its list kui-deployer holds nothing back for long, and the panel says why', async () => {
  const mails = await startMailServer();
  const answers = [JSON.stringify({ domains: [{ name: '127.0.0.1', project: 'shop' }], deployments: [] }), 'not json'];
  const list = await serve('22', (_request, response) => { response.end(answers.length > 1 ? answers.shift() : answers[0]); });
  let isBroken = false;
  const address = await serve('21', (request, response) => { if (isBroken) request.socket.destroy(); else response.end('x'); });
  const watchId = await add(address);
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  await DeployerService.add(DeployerDTO.parse({ url: list, token: 'x' }), userId);
  await startFetcher(['21', '22']);
  await startWorker();
  await expect.poll(async () => [(await watchOf(watchId)).watchState, (await DeployerService.list())[0]!.domains], { timeout: 10_000 }).toEqual(['UP', 1]);
  isBroken = true;
  await WatchService.checkNow(watchId);
  await expect.poll(() => mails.length, { timeout: 50_000, interval: 250 }).toBe(1);
  expect(mails[0]!.text).not.toContain('Deployment');
  expect((await DeployerService.list())[0]).toMatchObject({ problem: 'The answer is not JSON', domains: 1 });
}, 90_000);

it('a webhook hears of a change, signed, and again if it did not take it', async () => {
  const calls: { body: string; headers: Record<string, unknown> }[] = [];
  const hook = await serve('22', (request, response) => { let body = ''; request.on('data', (part) => { body += part; }).on('end', () => { calls.push({ body, headers: request.headers }); response.statusCode = calls.length === 1 ? 500 : 200; response.end(); }); });
  const { userId } = await createAdmin();
  const { secret } = await ChannelService.add(ChannelDTO.parse({ name: 'Hook', channelKind: 'WEBHOOK', to: '', url: `${hook}/in` }), userId);
  const text = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} of a page that says something</p>`).join('');
  let price = '4 TL';
  const address = await serve('21', (request, response) => { if (request.url === '/robots.txt') { response.statusCode = 404; response.end(); return; } response.setHeader('Content-Type', 'text/html'); response.end(`<main>${text}<p>Tea costs ${price}</p></main>`); });
  const watchId = await PageService.add(PageWatchDTO.parse({ name: 'Prices', siteName: 'Tea shop', url: address }), userId);
  await startFetcher(['21', '22']);
  await startWorker();

  const look = async () => { const at = (await watchOf(watchId)).lastCheckAt; await WatchService.checkNow(watchId); await expect.poll(async () => (await watchOf(watchId)).lastCheckAt?.getTime(), { timeout: 10_000 }).not.toBe(at?.getTime()); };
  await expect.poll(async () => (await watchOf(watchId)).lastCheckAt, { timeout: 10_000 }).not.toBeNull();
  await look();
  expect((await watchOf(watchId)).pageMemory?.baseId).toEqual(expect.any(String));
  price = '5 TL';
  for (let i = 0; i < 3; i++) await look();
  await expect.poll(() => calls.length, { timeout: 20_000 }).toBe(2);
  for (const { body, headers } of calls) expect(headers['x-watcher-signature']).toBe(`sha256=${createHmac('sha256', secret!).update(`${String(headers['x-watcher-timestamp'])}.${body}`).digest('hex')}`);
  const [first, second] = calls.map(({ body }) => JSON.parse(body) as { id: string; event: string });
  expect(second).toMatchObject({ id: first!.id, event: 'change', text: expect.stringContaining('5 TL') });
  expect(await (await systemRepository(Delivery)).find()).toMatchObject([{ deliveryKind: 'CHANGE', deliveryStatus: 'SENT', attempts: 2 }]);
}, 90_000);
