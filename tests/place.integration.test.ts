import { createServer } from 'node:http';
import { NextRequest, type NextResponse } from 'next/server';
import { expect, it } from 'vitest';
import { POST as results } from '@/app/api/places/results/route';
import { POST as work } from '@/app/api/places/work/route';
import { systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { FactWatchDTO } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import { Place } from '@/modules/place/entities/Place';
import { PlaceCheck } from '@/modules/place/entities/PlaceCheck';
import PlaceService from '@/modules/place/place.service';
import ProcessService from '@/modules/process/process.service';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { startMailServer } from './mail-server';
import { createAdmin } from './user';
import { add, closing, serve, start, startFetcher, watchOf } from './world';

const panel = `http://${testAddress('27')}`;
/** The real routes behind a real port. */
async function openPanel(): Promise<() => void> {
  const routes: Record<string, (request: NextRequest) => Promise<NextResponse>> = { '/api/places/work': work, '/api/places/results': results };
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part)).on('end', () => {
      const gone = new AbortController();
      response.on('close', () => gone.abort());
      void routes[request.url!]!(new NextRequest(`${panel}${request.url}`, { method: 'POST', headers: request.headers as Record<string, string>, body: Buffer.concat(parts), signal: gone.signal }))
        .then(async (answer) => { response.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(await answer.text()); });
    });
  });
  const close = (): void => { server.closeAllConnections(); server.close(); };
  closing.push(close);
  const [host, port] = testAddress('27').split(':') as [string, string];
  await new Promise<void>((resolve) => { server.listen(Number(port), host, resolve); });
  return close;
}
async function startPlace(token: string, digits: string[], more: Record<string, string> = {}) {
  const place = start('place/index.ts', { PANEL_URL: panel, PLACE_TOKEN: token, FETCHER_ALLOWED_TARGETS: [...digits, '29'].map(testAddress).join(','), NETWORK_REFERENCES: `http://${testAddress('29')}/`, ...more });
  await expect.poll(place.output, { timeout: 10_000 }).toContain('Place started');
  return place;
}
async function world() {
  await CheckService.keepDays();
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  for (const name of ['worker', 'fetcher'] as const) await ProcessService.beat(name);
  const keeper = new WatchKeeper(new AbortController().signal);
  const look = async (watchId: string) => { await WatchService.checkNow(watchId); await keeper.round(); await keeper.settled(); return watchOf(watchId); };
  const told = async () => { await IncidentService.round(new Date(Date.now() + 60_000)); return (await (await systemRepository(Delivery)).find()).map(({ subject }) => subject).sort(); };
  const answered = async (count: number) => expect.poll(async () => (await (await systemRepository(PlaceCheck)).find()).filter(({ checkResult }) => checkResult).length, { timeout: 8_000 }).toBe(count);
  const older = async (seconds: number) => { await (await systemRepository(PlaceCheck)).query(`UPDATE "place_check" SET "askedAt" = "askedAt" - make_interval(secs => $1)`, [seconds]); };
  const { placeId, token } = await PlaceService.add('Elsewhere', userId);
  const isThere = () => expect.poll(async () => (await PlaceService.list())[0]!.isAway, { timeout: 8_000 }).toBe(false);
  return { userId, look, told, answered, older, placeId, token, isThere };
}

it('a site that fails for one place only opens no incident, until it fails for the other one as well', async () => {
  let status = 200;
  const url = await serve('21', (_request, response) => { response.statusCode = status; response.end(); });
  await openPanel();
  // Our own fetcher may not go there, as if the site had blocked us.
  await startFetcher([]);
  const { userId, look, told, answered, older, token, isThere } = await world();
  await startPlace(token, ['21']);
  await isThere();
  const id = await add(`${url}/`);
  expect(await look(id)).toMatchObject({ watchState: 'SUSPECT', lastReason: 'ADDRESS_REFUSED' });
  await answered(1);
  await look(id);
  expect(await look(id)).toMatchObject({ watchState: 'ONE_PLACE' });
  expect(await told()).toEqual([expect.stringMatching(/^site .* is down from one place only$/)]);
  expect(await (await systemRepository(Incident)).count()).toBe(0);
  expect(await PlaceService.views(id)).toMatchObject([{ name: 'Elsewhere', lastResult: 'OK', checks: 1, failures: 0, medianMs: expect.any(Number) as number }]);

  // Later it is really down. What the other place saw long ago does not count.
  status = 500;
  await (await systemRepository(PlaceCheck)).query(`UPDATE "watch" SET "stateSince" = now() - interval '1 hour'`);
  await older(600);
  expect(await look(id)).toMatchObject({ watchState: 'ONE_PLACE' });
  await answered(2);
  expect(await look(id)).toMatchObject({ watchState: 'DOWN' });
  expect(await told()).toEqual([expect.stringMatching(/ is down$/), expect.stringMatching(/one place only$/)]);

  // The certificate and port kinds go there too.
  const port = await FactService.add(FactWatchDTO.parse({ watchKind: 'TCP', name: 'Port', siteName: 'Port', host: '127.0.0.1', port: Number(testAddress('21').split(':')[1]) }), userId);
  await look(port);
  await answered(3);
  await look(port);
  expect(await look(port)).toMatchObject({ watchState: 'ONE_PLACE' });
}, 60_000);

it('without the other place a real failure is still reported, and its silence is told once', async () => {
  await openPanel();
  await startFetcher(['21']);
  const { look, told, older, placeId, token, isThere } = await world();
  const place = await startPlace(token, ['21']);
  await isThere();
  place.child.kill('SIGKILL');
  await place.ended;
  const id = await add(`http://${testAddress('21')}/`);
  await look(id); await look(id);
  // It was there a moment ago, so it gets some seconds.
  expect(await look(id)).toMatchObject({ watchState: 'SUSPECT', lastReason: 'CONNECTION_REFUSED' });
  const { nextCheckAt } = await watchOf(id);
  expect(nextCheckAt!.getTime() - Date.now()).toBeLessThan(5_500);
  await (await systemRepository(PlaceCheck)).query(`UPDATE "watch" SET "stateSince" = now() - interval '1 minute'`);
  await older(36);
  expect(await look(id)).toMatchObject({ watchState: 'DOWN' });
  expect(await told()).toEqual([expect.stringMatching(/ is down$/)]);

  const places = await systemRepository(Place);
  await places.update({ placeId }, { seenAt: new Date(Date.now() - 11 * 60_000) });
  await PlaceService.round(new Date(), false);
  expect(await told()).toHaveLength(1);
  for (let i = 0; i < 2; i++) await PlaceService.round(new Date(), true);
  expect(await told()).toEqual(['The place "Elsewhere" is silent', expect.stringMatching(/ is down$/)]);
  await places.update({ placeId }, { seenAt: new Date() });
  for (let i = 0; i < 2; i++) await PlaceService.round(new Date(), true);
  expect((await told()).filter((subject) => subject.includes('Elsewhere'))).toEqual(['The place "Elsewhere" is back', 'The place "Elsewhere" is silent']);
}, 60_000);

it('the other place tells when the watcher is away, looks regularly, and is nobody without its token', async () => {
  const mail = await startMailServer();
  const url = await serve('21', (_request, response) => { response.end('fine'); });
  const close = await openPanel();
  await startFetcher(['21']);
  const { userId, look, answered, placeId, token, isThere } = await world();
  const place = await startPlace(token, ['21'], { SMTP_URL: process.env.SMTP_URL!, MAIL_FROM: 'place@example.com', MAIL_TO: 'owner@example.com', AWAY_SECONDS: '1' });
  await isThere();
  expect(await PlaceService.list()).toMatchObject([{ canTell: true }]);
  const id = await add(`${url}/`);
  await look(id);
  for (let i = 0; i < 2; i++) await PlaceService.round(new Date(), true);
  await answered(1);
  expect(await PlaceService.views(id)).toMatchObject([{ lastResult: 'OK', checks: 1 }]);

  close();
  await expect.poll(() => mail.length, { timeout: 20_000 }).toBe(1);
  expect(mail[0]).toMatchObject({ subject: 'kui-watcher does not work' });
  await openPanel();
  await expect.poll(() => mail.length, { timeout: 20_000 }).toBe(2);
  expect(mail[1]).toMatchObject({ subject: 'kui-watcher is back' });
  expect(place.output()).not.toContain(token);

  const ask = async (headers: Record<string, string>) => (await work(new NextRequest(`${panel}/api/places/work`, { method: 'POST', headers, body: JSON.stringify({ version: '1', canTell: false }) }))).status;
  expect(await ask({})).toBe(401);
  expect(await ask({ Authorization: `Bearer ${'x'.repeat(43)}` })).toBe(401);
  await PlaceService.renew(placeId, userId);
  expect(await ask({ Authorization: `Bearer ${token}` })).toBe(401);
}, 90_000);
