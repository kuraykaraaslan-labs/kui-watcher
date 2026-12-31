import { createServer as createTlsServer } from 'node:https';
import { createServer as createTcp } from 'node:net';
import { NextRequest } from 'next/server';
import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import { beat } from '@/modules/fact/fact.next';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { FactWatchDTO, TryFactDTO, type FactWatchForm } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import { FactMemorySchema, type FactMemory } from '@/modules/fact/fact.types';
import { service, startOrderServer } from '@/modules/fetcher/fetcher.server';
import { ProbeOrderSchema, type ProbeAnswer } from '@/modules/fetcher/fetcher.types';
import IncidentService from '@/modules/incident/incident.service';
import { PageChange } from '@/modules/page/entities/PageChange';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { authority } from './certificates';
import { testAddress } from './integration-env';
import { createAdmin } from './user';
import { add, checksOf, closing, serve, startFetcher, watchOf } from './world';

async function world() {
  await CheckService.keepDays();
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  const keeper = new WatchKeeper(new AbortController().signal);
  const round = async (): Promise<void> => { await keeper.round(); await keeper.settled(); };
  const look = async (watchId: string): Promise<Watch> => { await WatchService.checkNow(watchId); await round(); return watchOf(watchId); };
  const told = async () => { await IncidentService.round(new Date(Date.now() + 60_000)); return (await (await systemRepository(Delivery)).find({ order: { subject: 'ASC' } })).map(({ subject }) => subject); };
  const watch = async (input: Partial<FactWatchForm> & Pick<FactWatchForm, 'watchKind'>) => FactService.add(FactWatchDTO.parse({ name: 'It', siteName: 'Shop', ...input }), userId);
  return { userId, look, round, told, watch };
}
const portOf = (digits: string): number => Number(testAddress(digits).split(':')[1]);
/** A mail server of one line, or a silent one. */
const speak = (digits: string, text: string) => new Promise<void>((resolve) => { const server = createTcp((socket) => { socket.on('error', () => undefined); if (text) socket.write(text); }); closing.push(() => server.close()); server.listen(portOf(digits), '127.0.0.1', resolve); });

it('an expired, a wrong and an incomplete certificate are told apart, and the end is told in time, once', async () => {
  const { file, issue } = authority();
  const between = issue('Between', { extension: 'basicConstraints=critical,CA:TRUE' });
  expect(between.cert.length).toBeGreaterThan(0);
  const all = { 21: issue('good'), 22: issue('expired', { from: -90, to: -2 }), 23: issue('other.example', { extension: 'subjectAltName=DNS:other.example' }), 24: issue('incomplete', { by: 'Between' }), 26: issue('soon', { from: -84, to: 6.5 }) };
  for (const [digits, pair] of Object.entries(all)) {
    const server = createTlsServer(pair, (_request, response) => { response.end('fine'); });
    closing.push(() => { server.closeAllConnections(); server.close(); });
    await new Promise<void>((resolve) => { server.listen(portOf(digits), '127.0.0.1', resolve); });
  }
  await startFetcher(Object.keys(all), true, { NODE_EXTRA_CA_CERTS: file });
  const { look, round, told, watch } = await world();
  const tried = async (digits: string) => (await FactService.try(TryFactDTO.parse({ watchKind: 'CERTIFICATE', host: '127.0.0.1', port: portOf(digits) }))).problem;
  expect(await tried('21')).toBeNull();
  expect(await tried('22')).toMatchObject({ title: 'Certificate has ended', detail: expect.stringContaining('It ended on') });
  expect(await tried('23')).toEqual({ title: 'Certificate for another name', detail: 'It is for another name: other.example' });
  expect(await tried('24')).toMatchObject({ title: 'Certificate chain incomplete' });

  // The site and its certificate are watched, and one message is enough.
  const site = await add(`https://${testAddress('26')}/`);
  const certificate = await watch({ watchKind: 'CERTIFICATE', host: '127.0.0.1', port: portOf('26') });
  await round();
  for (const id of [site, certificate, site, certificate]) expect(await look(id)).toMatchObject({ watchState: 'UP', warnedDays: 7 });
  expect(await told()).toEqual([expect.stringMatching(/: the certificate of 127\.0\.0\.1 ends in 6 days$/)]);
  // A new one ends later, and the warnings begin anew.
  await (await systemRepository(Watch)).update({ watchId: certificate }, { fact: { ...(await watchOf(certificate)).fact!, port: portOf('21') } });
  expect(await look(certificate)).toMatchObject({ warnedDays: null, watchState: 'UP' });
}, 60_000);

it('a job that does not call is reported, and it is back with its next call', async () => {
  const { look, told, watch, round } = await world();
  await expect(watch({ watchKind: 'HEARTBEAT', siteName: '' })).rejects.toThrow('the site that the job belongs to');
  const id = await watch({ watchKind: 'HEARTBEAT', name: 'Backup', intervalSeconds: 3_600, graceSeconds: 300 });
  const address = await FactService.beatAddress(id);
  expect(address).toMatch(/^https:\/\/panel\.example\.com\/api\/beat\/[\w-]{43}$/);
  const secret = address.split('/').at(-1)!;
  const call = async (event?: string) => { const { status } = await beat(new NextRequest(address, { method: 'POST' }), { params: Promise.resolve({ secret, ...(event ? { event } : {}) }) }); await round(); return status; };
  const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
  const past = async (change: Partial<FactMemory>) => { await (await systemRepository(Watch)).update({ watchId: id }, { factMemory: { ...FactMemorySchema.parse((await watchOf(id)).factMemory), ...change } }); };

  await round();
  expect(await watchOf(id)).toMatchObject({ watchState: 'NEW', isMeasured: false, lastReason: 'NO_BEAT' });
  expect(await call()).toBe(200);
  const waiting = await watchOf(id);
  expect(waiting).toMatchObject({ watchState: 'UP', isMeasured: true, lastReason: null });
  expect(waiting.nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(64 * 60_000);
  await past({ since: ago(9_000), beatAt: ago(64) });
  expect((await look(id)).watchState).toBe('UP');
  // The backup is left out.
  await past({ beatAt: ago(66) });
  expect(await look(id)).toMatchObject({ watchState: 'DOWN', lastReason: 'JOB_MISSING' });
  expect(await told()).toEqual(['Shop is down']);
  await call('start');
  expect((await watchOf(id)).watchState).toBe('DOWN');
  await past({ startedAt: ago(2) });
  await call('done');
  expect(await watchOf(id)).toMatchObject({ watchState: 'UP', lastMs: expect.closeTo(120_000, -4) as number });
  expect(await told()).toEqual(['Shop is down', 'Shop is up again']);
  await call('fail');
  expect(await watchOf(id)).toMatchObject({ watchState: 'DOWN', lastReason: 'JOB_FAILED' });
  await call('done');
  await past({ startedAt: ago(6), beatAt: ago(30), failedAt: null });
  expect(await look(id)).toMatchObject({ watchState: 'DOWN', lastReason: 'JOB_STUCK' });
  await call('done');

  // The watcher itself was away: nobody can know whether the job called.
  await past({ beatAt: ago(200), startedAt: null, failedAt: null });
  await (await systemRepository(Watch)).update({ watchId: id }, { nextCheckAt: new Date(Date.now() - 130 * 60_000) });
  await round();
  expect(await watchOf(id)).toMatchObject({ watchState: 'UP', isMeasured: false, lastReason: 'WATCHER_AWAY' });
  expect((await checksOf(id)).at(-1)).toMatchObject({ checkResult: 'NOT_MEASURED' });
  expect((await beat(new NextRequest(address), { params: Promise.resolve({ secret: 'x'.repeat(43) }) })).status).toBe(404);
}, 60_000);

it('a port with its greeting', async () => {
  await speak('21', '220 mail.example.com ESMTP\r\n');
  await speak('22', '');
  await startFetcher(['21', '22', '23']);
  await serve('24', (_request, response) => { response.end(); });
  const { look, watch } = await world();
  const at = (digits: string, greeting = '') => watch({ watchKind: 'TCP', name: digits, host: '127.0.0.1', port: portOf(digits), greeting });
  expect(await look(await at('21', '220'))).toMatchObject({ watchState: 'UP', url: testAddress('21') });
  expect(await look(await at('22'))).toMatchObject({ watchState: 'UP' });
  expect(await look(await at('21', '554'))).toMatchObject({ watchState: 'SUSPECT', lastReason: 'GREETING', lastDetail: 'The server says "220 mail.example.com ESMTP"' });
  expect(await look(await at('23'))).toMatchObject({ lastReason: 'CONNECTION_REFUSED' });
  // Not named in the settings of the fetcher.
  expect(await look(await at('24'))).toMatchObject({ lastReason: 'ADDRESS_REFUSED' });
}, 60_000);

it('a change of name servers is told, once it is certain; an expected record that is missing is a failure', async () => {
  let records = ['ns1.example.net', 'ns2.example.net'];
  const server = await startOrderServer(process.env.FETCHER_SOCKET!, [service('/probe', ProbeOrderSchema, async (): Promise<ProbeAnswer> => ({ address: null, ms: 5, certificate: null, greeting: null, records, failure: null }))]);
  closing.push(() => { server.closeAllConnections(); server.close(); });
  const { look, told, watch } = await world();
  const id = await watch({ watchKind: 'DNS', host: 'example.com', recordType: 'NS', name: 'Name servers' });
  await look(id); await look(id);
  records = ['ns1.evil.example', 'ns2.example.net'];
  await look(id);
  records = ['ns1.example.net', 'ns2.example.net'];
  await look(id);
  expect(await told()).toEqual([]);
  records = ['ns1.evil.example', 'ns2.example.net'];
  await look(id); await look(id); await look(id);
  expect(await told()).toEqual(['Shop, Name servers: other NS records']);
  expect(await (await systemRepository(PageChange)).find()).toMatchObject([{ addedText: 'ns1.evil.example', removedText: 'ns1.example.net' }]);
  expect(await look(await watch({ watchKind: 'DNS', host: 'example.com', recordType: 'NS', expected: 'ns1.example.net\nNS2.example.net.' }))).toMatchObject({ watchState: 'SUSPECT', lastReason: 'RECORD', lastDetail: expect.stringContaining('Missing: "ns1.example.net"') });
}, 60_000);
