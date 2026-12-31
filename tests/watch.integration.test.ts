import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type RequestListener, type Server } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import CheckService from '@/modules/check/check.service';
import { Check } from '@/modules/check/entities/Check';
import SiteService from '@/modules/site/site.service';
import { AddSitesDTO } from '@/modules/site/site.dto';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO, type WatchSettingsForm } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { createAdmin } from './user';

const closing: (() => void)[] = [];
afterEach(() => { for (const close of closing.splice(0)) close(); });

function serve(digits: string, handler: RequestListener): Promise<string> {
  const [host, port] = testAddress(digits).split(':') as [string, string];
  const server: Server = createServer(handler);
  closing.push(() => { server.closeAllConnections(); server.close(); });
  return new Promise((resolve) => server.listen(Number(port), host, () => resolve(`http://${host}:${port}`)));
}
function start(file: string, env: Record<string, string | undefined>) {
  const child: ChildProcess = spawn('node', ['--conditions=react-server', '--import', 'tsx', file], { env: { PATH: process.env.PATH!, ...env } as unknown as NodeJS.ProcessEnv });
  closing.push(() => child.kill('SIGKILL'));
  let output = '';
  for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
  return { child, output: () => output, ended: new Promise<number | null>((resolve) => { child.once('exit', resolve); }) };
}
async function startFetcher(...digits: string[]) {
  const fetcher = start('fetcher/index.ts', { FETCHER_SOCKET: process.env.FETCHER_SOCKET, FETCHER_ALLOWED_TARGETS: digits.map(testAddress).join(',') });
  await expect.poll(fetcher.output, { timeout: 10_000 }).toContain('Fetcher started');
  return fetcher;
}
async function startWorker() {
  const { DATABASE_URL, ACCESS_TOKEN_SECRET, SETTINGS_ENCRYPTION_KEY, FETCHER_SOCKET } = process.env;
  const worker = start('worker/index.ts', { DATABASE_URL, ACCESS_TOKEN_SECRET, SETTINGS_ENCRYPTION_KEY, FETCHER_SOCKET });
  await expect.poll(worker.output, { timeout: 15_000 }).toContain('Worker started');
  return worker;
}
async function add(url: string, input: Partial<WatchSettingsForm> = {}): Promise<string> {
  const { userId } = await createAdmin();
  const name = `site ${Math.random()}`;
  await (await systemDataSource()).query('INSERT INTO "site" ("name") VALUES ($1)', [name]);
  const [{ siteId }] = await (await systemDataSource()).query('SELECT "siteId" FROM "site" WHERE "name" = $1', [name]);
  return WatchService.add(siteId, WatchSettingsDTO.parse({ name: 'Up', url, intervalSeconds: 30, ...input }), userId);
}
const watchOf = async (watchId: string) => (await systemRepository(Watch)).findOneByOrFail({ watchId });
const checksOf = async (watchId: string) => (await systemRepository(Check)).find({ where: { watchId }, order: { startedAt: 'ASC' } });

it('a watch is checked at once and then on time; another one that hangs does not delay it', async () => {
  const good = await serve('21', (_request, response) => { response.end('Welcome'); });
  const hanging = await serve('22', () => undefined);
  // The same address with another port would count as the same host.
  const slow = await add(hanging.replace('127.0.0.1', 'localhost'), {});
  await (await systemRepository(Watch)).update({ watchId: slow }, { url: `${hanging}/`, host: 'other.example' });
  const watchId = await add(good, { mustContain: 'Welcome' });
  await startFetcher('21', '22');
  await startWorker();
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('UP');
  const { plannedAt } = await watchOf(watchId);
  await expect.poll(async () => (await checksOf(watchId)).length, { timeout: 40_000, interval: 500 }).toBe(2);
  const second = (await checksOf(watchId))[1]!;
  expect(second.plannedAt).toEqual(plannedAt);
  expect(second.startedAt.getTime() - plannedAt.getTime()).toBeLessThan(2_000);
  await expect.poll(async () => (await checksOf(slow))[0], { timeout: 25_000, interval: 500 }).toMatchObject({ checkResult: 'FAILED', reason: 'TIMEOUT' });
}, 90_000);

it('goes down after two more quick looks, since the first failure, and keeps what was said', async () => {
  let isBroken = false;
  const address = await serve('21', (_request, response) => { response.statusCode = isBroken ? 500 : 200; response.end('Welcome'); });
  const watchId = await add(address, { intervalSeconds: 3_600 });
  await startFetcher('21');
  await startWorker();
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('UP');
  isBroken = true;
  await WatchService.checkNow(watchId);
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('SUSPECT');
  const { stateSince } = await watchOf(watchId);
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 40_000, interval: 500 }).toBe('DOWN');
  expect(await watchOf(watchId)).toMatchObject({ stateSince, lastReason: 'STATUS' });
  const failures = (await checksOf(watchId)).filter(({ checkResult }) => checkResult === 'FAILED');
  expect(failures.map(({ evidence }) => evidence?.text ?? null)).toEqual(['Welcome', null, null]);
  isBroken = false;
  await WatchService.checkNow(watchId);
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 20_000, interval: 500 }).toBe('UP');
}, 90_000);

it('a worker that is killed in the middle loses no check, and none runs twice at once', async () => {
  let running = 0;
  let most = 0;
  let hits = 0;
  let isQuick = false;
  const address = await serve('21', (_request, response) => {
    most = Math.max(most, ++running); hits++;
    response.once('close', () => { running--; });
    if (isQuick) response.end('x');
  });
  const watchId = await add(address);
  await startFetcher('21');
  const first = await startWorker();
  await expect.poll(() => running, { timeout: 5_000 }).toBe(1);
  first.child.kill('SIGKILL');
  await first.ended;
  // The fetcher notices that nobody waits.
  await expect.poll(() => running, { timeout: 5_000 }).toBe(0);
  expect((await watchOf(watchId)).leaseId).not.toBeNull();
  isQuick = true;
  await startWorker();
  await expect.poll(async () => (await checksOf(watchId)).length, { timeout: 45_000, interval: 500 }).toBeGreaterThan(0);
  expect((await checksOf(watchId))[0]).toMatchObject({ checkResult: 'OK' });
  expect([most, hits]).toEqual([1, 2]);
}, 90_000);

it('an orderly end gives the check back at once', async () => {
  let hits = 0;
  const address = await serve('21', () => { hits++; });
  const watchId = await add(address);
  await startFetcher('21');
  const worker = await startWorker();
  await expect.poll(() => hits, { timeout: 5_000 }).toBe(1);
  worker.child.kill('SIGTERM');
  expect(await worker.ended).toBe(0);
  expect(await watchOf(watchId)).toMatchObject({ leaseId: null, leaseUntil: null, watchState: 'NEW' });
}, 40_000);

it('missed checks are not made up for: one gap, one check, and the beat of before', async () => {
  const address = await serve('21', (_request, response) => { response.end('x'); });
  const watchId = await add(address);
  const missed = new Date(Date.now() - 3 * 3_600_000);
  await (await systemRepository(Watch)).update({ watchId }, { nextCheckAt: missed, plannedAt: missed });
  await startFetcher('21');
  await startWorker();
  await expect.poll(async () => (await checksOf(watchId)).map(({ checkResult }) => checkResult), { timeout: 10_000 }).toEqual(['NOT_MEASURED', 'OK']);
  expect((await checksOf(watchId))[0]).toMatchObject({ plannedAt: missed, reason: 'WATCHER_AWAY' });
  const { plannedAt } = await watchOf(watchId);
  expect((plannedAt.getTime() - missed.getTime()) % 30_000).toBe(0);
}, 40_000);

it('without the fetcher nothing is said about the site', async () => {
  const watchId = await add('https://example.com');
  await startWorker();
  await expect.poll(async () => (await checksOf(watchId))[0], { timeout: 10_000 }).toMatchObject({ checkResult: 'NOT_MEASURED', reason: 'FETCHER_AWAY' });
  expect(await watchOf(watchId)).toMatchObject({ watchState: 'NEW', isMeasured: false });
}, 40_000);

it('headers are stored encrypted, never shown, and not taken to another host', async () => {
  const seen: unknown[] = [];
  const address = await serve('21', (request, response) => { seen.push(request.headers['x-key']); response.end('x'); });
  const { userId } = await createAdmin();
  const watchId = await add(address, { headers: [{ name: 'X-Key', value: 'very-secret' }] });
  expect((await watchOf(watchId)).headers).not.toContain('very-secret');
  expect(JSON.stringify(await WatchService.list())).not.toMatch(/very-secret|"headers"/);
  await startFetcher('21');
  const kept = { name: 'Up', headers: [{ name: 'X-Key', value: null }] };
  expect((await WatchService.try(WatchSettingsDTO.parse({ ...kept, url: `${address}/x` }), watchId)).verdict.result).toBe('OK');
  expect(seen).toEqual(['very-secret']);
  const elsewhere = WatchSettingsDTO.parse({ ...kept, url: 'https://elsewhere.example' });
  await expect(WatchService.try(elsewhere, watchId)).rejects.toMatchObject({ statusCode: 400 });
  await expect(WatchService.change(watchId, elsewhere, userId)).rejects.toMatchObject({ statusCode: 400 });
  await WatchService.change(watchId, WatchSettingsDTO.parse({ ...kept, url: address }), userId);
  expect(WatchService.order(await watchOf(watchId)).headers).toEqual({ 'X-Key': 'very-secret' });
}, 40_000);

it('a kept sample stays with its address, and is not in the list', async () => {
  const { userId } = await createAdmin();
  const sample = { takenAt: '2027-01-01T00:00:00.000Z', url: 'https://a.example/', status: 200, headers: { server: 'x' }, text: 'good\0', totalMs: 5 };
  const watchId = await add('https://a.example', { sample });
  expect((await WatchService.get(watchId)).sample).toEqual({ ...sample, text: 'good' });
  expect((await WatchService.list())[0]).not.toHaveProperty('sample');
  await WatchService.change(watchId, WatchSettingsDTO.parse({ name: 'Up', url: 'https://a.example' }), userId);
  expect((await WatchService.get(watchId)).sample).not.toBeNull();
  await WatchService.change(watchId, WatchSettingsDTO.parse({ name: 'Up', url: 'https://b.example' }), userId);
  expect((await WatchService.get(watchId)).sample).toBeNull();
});

it('adds pasted addresses once, pauses, goes on and deletes with the history', async () => {
  const { userId } = await createAdmin();
  const input = AddSitesDTO.parse({ addresses: 'a.example Alpha\nb.example/shop', tags: ['own'] });
  expect(await SiteService.addMany(input, userId)).toEqual({ added: 2, skipped: [] });
  expect(await SiteService.addMany(input, userId)).toEqual({ added: 0, skipped: ['Alpha', 'b.example/shop'] });
  expect(await SiteService.addMany(AddSitesDTO.parse({ addresses: 'a.example Other name\nc.example Alpha' }), userId)).toMatchObject({ added: 0 });
  const [first] = await WatchService.list();
  expect(first).toMatchObject({ url: 'https://a.example/', site: { name: 'Alpha', tags: ['own'] }, recent: [] });
  await WatchService.setPaused(first!.watchId, true, userId);
  expect(await watchOf(first!.watchId)).toMatchObject({ isPaused: true, nextCheckAt: null });
  await expect(WatchService.checkNow(first!.watchId)).rejects.toMatchObject({ statusCode: 409 });
  await WatchService.setPaused(first!.watchId, false, userId);
  expect((await watchOf(first!.watchId)).nextCheckAt).not.toBeNull();
  await CheckService.keepDays();
  await (await systemRepository(Check)).insert({ checkId: crypto.randomUUID(), watchId: first!.watchId, startedAt: new Date(), plannedAt: new Date(), checkResult: 'OK' });
  await SiteService.remove(first!.site.siteId, userId);
  expect(await (await systemRepository(Check)).count()).toBe(0);
});

it('keeps the history for 14 days', async () => {
  const days = async (): Promise<string[]> => (await (await systemDataSource()).query(`SELECT inhrelid::regclass::text AS name FROM pg_inherits WHERE inhparent = '"check"'::regclass ORDER BY 1`)).map(({ name }: { name: string }) => name);
  const day = (offset: number): Date => new Date(Date.now() + offset * 86_400_000);
  await CheckService.keepDays(day(-20));
  const old = `check_${day(-20).toISOString().slice(0, 10).replaceAll('-', '')}`;
  expect(await days()).toContain(old);
  await CheckService.keepDays();
  expect(await days()).not.toContain(old);
  expect((await days()).length).toBeGreaterThanOrEqual(4);
});
