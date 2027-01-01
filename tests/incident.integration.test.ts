import { createHmac } from 'node:crypto';
import { In } from 'typeorm';
import { expect, it } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { ChannelDTO, type ChannelForm } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { DeliveryKeeper } from '@/modules/channel/delivery.keeper';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import { MaintenanceDTO } from '@/modules/maintenance/maintenance.dto';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { startMailServer } from './mail-server';
import { createAdmin } from './user';
import { add, checksOf, closing, serve, startFetcher, startWorker, watchOf } from './world';

const addChannel = async (input: Partial<ChannelForm> = {}) => ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com', ...input }), (await createAdmin()).userId);
const incidents = async () => (await systemRepository(Incident)).find({ relations: { watches: true }, order: { openedAt: 'ASC' } });
const deliveries = async () => (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } });
const kinds = async () => (await deliveries()).map(({ deliveryKind }) => deliveryKind);

it('one message when it fails, one when it is back, and none in between', async () => {
  const mails = await startMailServer();
  let isBroken = false;
  const address = await serve('21', (request, response) => { if (isBroken) request.socket.destroy(); else response.end('x'); });
  const watchId = await add(`${address}/?key=very-secret`, { intervalSeconds: 60 });
  await addChannel();
  await startFetcher(['21']);
  await startWorker();
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('UP');
  isBroken = true;
  const begin = Date.now();
  await WatchService.checkNow(watchId);
  await expect.poll(() => mails.length, { timeout: 40_000, interval: 250 }).toBe(1);
  // With the longest wait for the regular check, a minute, this stays under 90 seconds.
  expect(mails[0]!.at - begin).toBeLessThan(29_000);
  expect(mails[0]).toMatchObject({ to: ['owner@example.com'], subject: expect.stringMatching(/ is down$/) });
  expect(mails[0]!.text).toContain('Connection lost');
  expect(mails[0]!.text).not.toContain('very-secret');
  isBroken = false;
  await WatchService.checkNow(watchId);
  await expect.poll(() => mails.length, { timeout: 25_000, interval: 250 }).toBe(2);
  expect(mails[1]!.subject).toMatch(/ is up again$/);
  expect((await incidents()).map(({ closedAt }) => closedAt !== null)).toEqual([true]);
}, 90_000);

it('ten sites of one server fail together: one message', async () => {
  const mails = await startMailServer();
  let isBroken = false;
  const address = await serve('21', (request, response) => { if (isBroken) request.socket.destroy(); else response.end('x'); });
  const ids: string[] = [];
  for (let i = 0; i < 10; i++) {
    ids.push(await add(`${address}/${i}`, { intervalSeconds: 86_400 }));
    await (await systemRepository(Watch)).update({ watchId: ids[i]! }, { host: `${i}.example` });
  }
  await addChannel();
  await startFetcher(['21']);
  await startWorker();
  const count = async (watchState: Watch['watchState']) => (await systemRepository(Watch)).countBy({ watchState });
  await expect.poll(() => count('UP'), { timeout: 10_000 }).toBe(10);
  isBroken = true;
  await WatchService.checkNow(ids[0]!);
  await expect.poll(() => mails.length, { timeout: 45_000, interval: 250 }).toBe(1);
  expect(mails[0]!.subject).toMatch(/^10 sites are down/);
  await expect.poll(() => count('DOWN')).toBe(10);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect([mails.length, (await incidents()).length]).toEqual([1, 1]);
}, 90_000);

it('the mail server is away: the message arrives another way, and the failure is shown', async () => {
  const calls: { body: string; headers: Record<string, unknown> }[] = [];
  const hook = await serve('22', (request, response) => { let body = ''; request.on('data', (part) => { body += part; }).on('end', () => { calls.push({ body, headers: request.headers }); response.end(); }); });
  const watchId = await add('https://a.example');
  const { channelId } = await addChannel();
  const { secret } = await addChannel({ name: 'Hook', channelKind: 'WEBHOOK', to: '', url: `${hook}/in`, position: 2, tags: ['only-others'] });
  await startFetcher(['22']);
  // What can wait is not for others, also when nobody else is left.
  await (await systemDataSource()).transaction(async (manager) => ChannelService.queue(manager, await manager.findBy(Channel, { channelId }), { kind: 'MORNING', subject: 'Good morning', text: 'x', data: {} }, null, new Date()));
  await startWorker();
  await (await systemRepository(Watch)).update({ watchId }, { isPaused: true });
  const watch = await watchOf(watchId);
  await (await systemDataSource()).transaction((manager) => IncidentService.wentDown(manager, watch, { since: new Date(), reason: 'TIMEOUT', detail: null }, new Date()));
  await expect.poll(() => calls.length, { timeout: 45_000, interval: 250 }).toBe(1);
  const { body, headers } = calls[0]!;
  // This one is only for others, so it hears that there is something, and not what.
  expect(JSON.parse(body)).toMatchObject({ event: 'down', text: expect.stringContaining('because "Mail" does not work') });
  expect(body).not.toMatch(/a\.example|TIMEOUT|site 0/);
  expect(headers['x-watcher-signature']).toBe(`sha256=${createHmac('sha256', secret!).update(`${String(headers['x-watcher-timestamp'])}.${body}`).digest('hex')}`);
  await expect.poll(async () => (await deliveries()).filter(({ deliveryKind }) => deliveryKind === 'DOWN').map(({ deliveryStatus, isFallback }) => [deliveryStatus, isFallback])).toEqual([['FAILED', false], ['SENT', true]]);
  expect((await (await systemRepository(Channel)).findOneByOrFail({ channelId })).lastError).toContain('ECONNREFUSED');
}, 90_000);

it('our own network is away: nothing is said about the site, and the history has a gap', async () => {
  const mails = await startMailServer();
  const address = await serve('21', (_request, response) => { response.end('x'); });
  const watchId = await add(address, { intervalSeconds: 3_600 });
  await addChannel();
  await startFetcher(['21'], false);
  await startWorker();
  await expect.poll(async () => (await watchOf(watchId)).watchState, { timeout: 5_000 }).toBe('UP');
  for (const close of closing.splice(1, 1)) close();
  for (let round = 2; round <= 5; round++) {
    await WatchService.checkNow(watchId);
    await expect.poll(async () => (await checksOf(watchId)).length, { timeout: 10_000 }).toBe(round);
  }
  expect((await checksOf(watchId)).map(({ checkResult, reason }) => reason ?? checkResult)).toEqual(['OK', 'NO_NETWORK', 'NO_NETWORK', 'NO_NETWORK', 'NO_NETWORK']);
  expect(await watchOf(watchId)).toMatchObject({ watchState: 'UP', isMeasured: false });
  expect([mails.length, (await incidents()).length]).toEqual([0, 0]);
}, 60_000);

/** Without processes, and with a clock of its own. */
async function story() {
  const at = new Date('2027-01-05T10:00:00Z');
  const minutes = (count: number): Date => new Date(at.getTime() + count * 60_000);
  const run = async (work: (manager: Parameters<typeof IncidentService.wentDown>[0]) => Promise<void>) => (await systemDataSource()).transaction(work);
  const down = async (watchId: string, minute: number) => { const watch = await watchOf(watchId); await run((manager) => IncidentService.wentDown(manager, watch, { since: minutes(minute), reason: 'STATUS', detail: null }, minutes(minute))); };
  const up = (watchId: string, minute: number) => run((manager) => IncidentService.cameBack(manager, watchId, minutes(minute)));
  /** As if everything had been sent at once. */
  const sent = async () => { await (await systemRepository(Delivery)).createQueryBuilder().update().set({ deliveryStatus: 'SENT' }).execute(); };
  return { minutes, down, up, sent };
}

it('reminds until somebody says "I know"', async () => {
  const { minutes, down, up, sent } = await story();
  const { userId } = await createAdmin();
  await addChannel({ remindMinutes: 30 });
  await addChannel({ name: 'Quiet one', remindMinutes: '' });
  const watchId = await add('https://a.example');
  await down(watchId, 0);
  await IncidentService.round(minutes(0));
  expect(await kinds()).toEqual([]);
  for (const minute of [1, 2, 20]) { await IncidentService.round(minutes(minute)); await sent(); }
  expect(await kinds()).toEqual(['DOWN', 'DOWN']);
  for (const minute of [32, 33, 63]) { await IncidentService.round(minutes(minute)); await sent(); }
  expect(await kinds()).toEqual(['DOWN', 'DOWN', 'REMINDER', 'REMINDER']);
  expect((await deliveries())[2]!.subject).toContain('is still down after 32 min');
  const [{ incidentId }] = await incidents() as [Incident];
  await IncidentService.change(incidentId, { isAcknowledged: true, note: 'On it' }, userId);
  await IncidentService.round(minutes(200));
  await up(watchId, 201);
  expect(await kinds()).toEqual(['DOWN', 'DOWN', 'REMINDER', 'REMINDER', 'UP', 'UP']);
  expect(await IncidentService.get(incidentId)).toMatchObject({ acknowledgedBy: 'Owner', note: 'On it', watches: [{ reason: 'STATUS' }], deliveries: expect.arrayContaining([expect.objectContaining({ channelName: 'Mail', deliveryKind: 'UP' })]) });
});

it('what depends on something that is down says nothing of its own', async () => {
  const { minutes, down, up } = await story();
  const { userId } = await createAdmin();
  await addChannel();
  const server = await add('https://server.example');
  const middle = await add('https://middle.example', { dependsOnId: server });
  const site = await add('https://site.example', { dependsOnId: middle });
  await down(server, 0);
  await IncidentService.round(minutes(1));
  await down(site, 5);
  await IncidentService.round(minutes(6));
  expect(await kinds()).toEqual(['DOWN']);
  expect((await incidents()).map(({ watches }) => watches.length)).toEqual([2]);
  await up(server, 7);
  expect(await kinds()).toEqual(['DOWN']);
  await up(site, 8);
  expect(await kinds()).toEqual(['DOWN', 'UP']);
  await expect(WatchService.change(server, WatchSettingsDTO.parse({ name: 'Up', url: 'https://server.example', dependsOnId: site }), userId)).rejects.toMatchObject({ statusCode: 400 });
});

it('a server that comes back with stumbles stays one incident, with one message at each end', async () => {
  const { minutes, down, up } = await story();
  await addChannel();
  const ids = [await add('https://a.example'), await add('https://b.example'), await add('https://c.example')];
  await (await systemRepository(Watch)).update({ watchId: In(ids) }, { serverAddress: '192.0.2.1' });
  const [a, b, c] = ids as [string, string, string];
  for (const id of ids) await down(id, 0);
  await IncidentService.round(minutes(1));
  // It answers now and then before it is well.
  await up(a, 600); await down(a, 601); await up(b, 602); await down(b, 607); await up(a, 609);
  await IncidentService.round(minutes(609));
  await up(c, 610); await up(b, 611);
  expect(await kinds()).toEqual(['DOWN', 'UP']);
  const [incident, ...more] = await incidents();
  expect([more.length, incident!.closedAt, incident!.watches.length]).toEqual([0, minutes(611), 5]);
  const last = (await deliveries()).at(-1)!;
  expect(last.subject).toMatch(/^3 sites are up again/);
  expect(last.text.match(/https:\/\/a\.example/g)).toHaveLength(1);
  expect((await IncidentService.get(incident!.incidentId)).sameServer).toEqual({ address: '192.0.2.1', failed: 3, others: 0 });
  expect((await IncidentService.get(incident!.incidentId, true)).sameServer).toBeNull();
  // After the end, or long after it came back, it is something new.
  await down(a, 612); await down(b, 612);
  await IncidentService.round(minutes(613));
  await up(a, 614); await down(a, 660);
  expect((await incidents()).map(({ watches }) => watches.length).sort()).toEqual([1, 2, 5]);
});

it('planned maintenance is quiet; what is still down afterwards is told', async () => {
  const { minutes, down, up } = await story();
  const { userId } = await createAdmin();
  await addChannel();
  await MaintenanceService.add(MaintenanceDTO.parse({ name: 'Update', startsAt: minutes(-5).toISOString(), endsAt: minutes(60).toISOString() }), userId);
  const [first, second] = [await add('https://a.example'), await add('https://b.example')];
  await down(first, 0);
  await IncidentService.round(minutes(10));
  await up(first, 20);
  expect(await kinds()).toEqual([]);
  await down(second, 30);
  await IncidentService.round(minutes(59));
  expect(await kinds()).toEqual([]);
  await IncidentService.round(minutes(61));
  expect(await kinds()).toEqual(['DOWN']);
});

it('each channel gets what is meant for it; quiet hours hold back all but "down"', async () => {
  const { minutes, down, up } = await story();
  // 10:00 UTC is quiet here.
  const { channelId } = await addChannel({ quietFrom: '09:00', quietTo: '12:00' });
  await addChannel({ name: 'Shops', tags: ['shop'] });
  const watchId = await add('https://a.example');
  await down(watchId, 0);
  await IncidentService.round(minutes(1));
  await up(watchId, 2);
  const rows = await deliveries();
  expect(rows.map(({ channelId: id, deliveryKind, nextAttemptAt }) => [id, deliveryKind, nextAttemptAt.toISOString()])).toEqual([[channelId, 'DOWN', '2027-01-05T10:01:00.000Z'], [channelId, 'UP', '2027-01-05T12:00:00.000Z']]);
});

it('a pause or a deletion ends an incident without a message', async () => {
  const { minutes, down } = await story();
  const { userId } = await createAdmin();
  await addChannel();
  const [first, second] = [await add('https://a.example'), await add('https://b.example')];
  await down(first, 0);
  await down(second, 0);
  await IncidentService.round(minutes(1));
  await WatchService.setPaused(first, true, userId);
  await WatchService.remove(second, userId);
  expect(await kinds()).toEqual(['DOWN']);
  expect((await incidents()).map(({ closedAt, watches }) => [closedAt !== null, watches.length])).toEqual([[true, 2]]);
});

it('a channel keeps its secrets, can be tried, and says why it does not work', async () => {
  const { userId } = await createAdmin();
  const { channelId, secret } = await addChannel({ name: 'Hook', channelKind: 'WEBHOOK', to: '', url: 'https://hooks.example/very-secret' });
  expect(secret).toHaveLength(43);
  expect(JSON.stringify(await ChannelService.list())).not.toContain('very-secret');
  expect(JSON.stringify(await (await systemRepository(Channel)).find())).not.toContain('very-secret');
  await ChannelService.change(channelId, ChannelDTO.parse({ name: 'Hook 2', channelKind: 'WEBHOOK' }), userId);
  expect((await ChannelService.list()).items[0]).toMatchObject({ name: 'Hook 2', shown: 'hooks.example' });
  await startFetcher([]);
  await ChannelService.change(channelId, ChannelDTO.parse({ name: 'Hook 2', channelKind: 'WEBHOOK', url: `http://${testAddress('28')}/` }), userId);
  await expect(ChannelService.test(channelId)).rejects.toMatchObject({ statusCode: 502, message: expect.stringContaining('not on the public internet') });
  expect((await ChannelService.list()).items[0]!.lastError).toContain('not on the public internet');
  await expect(addChannel({ channelKind: 'WEBHOOK', to: '' })).rejects.toMatchObject({ statusCode: 400 });
  const mails = await startMailServer();
  const mail = await addChannel({ to: 'a@example.com, b@example.com' });
  await ChannelService.test(mail.channelId);
  expect(mails).toMatchObject([{ to: ['a@example.com', 'b@example.com'], subject: 'kui-watcher: test' }]);
});

it('waits longer for a watch on the same server than for another one', async () => {
  const [first, neighbour] = [await add('https://a.example'), await add('https://b.example')];
  await addChannel();
  const watches = await systemRepository(Watch);
  const begin = Date.now();
  await watches.update({ watchId: first }, { watchState: 'DOWN', serverAddress: '192.0.2.1' });
  await watches.update({ watchId: neighbour }, { watchState: 'SUSPECT', serverAddress: '192.0.2.1' });
  await (await systemDataSource()).transaction(async (manager) => IncidentService.wentDown(manager, await manager.findOneByOrFail(Watch, { watchId: first }), { since: new Date(begin), reason: 'TIMEOUT', detail: null }, new Date(begin)));
  await IncidentService.round(new Date(begin + 13_000));
  expect(await kinds()).toEqual([]);
  await watches.update({ watchId: neighbour }, { serverAddress: '192.0.2.2' });
  await IncidentService.round(new Date(begin + 11_000));
  expect(await kinds()).toEqual([]);
  await IncidentService.round(new Date(begin + 13_000));
  expect(await kinds()).toEqual(['DOWN']);
});

it('many messages in a short time are slowed down and collected, but a new failure is told within two minutes', async () => {
  const mails = await startMailServer();
  const { channelId } = await addChannel();
  const now = Date.now();
  const at = (minute: number) => new Date(now + minute * 60_000);
  const keeper = new DeliveryKeeper();
  const tell = async (kind: 'DOWN' | 'UP', site: string, minute: number) => {
    const manager = (await systemDataSource()).manager;
    await ChannelService.queue(manager, await manager.findBy(Channel, { channelId }), { kind, subject: `${site} ${kind}`, text: 'x', data: { watches: [{ site }] } }, null, at(minute));
  };
  // The keeper notes the real time of sending, so it is moved to the clock of this story.
  const run = async (minute: number) => { const before = mails.length; await keeper.round(at(minute)); await keeper.settled(); if (mails.length > before) await (await systemRepository(Delivery)).query(`UPDATE "delivery" SET "sentAt" = $1 WHERE "sentAt" BETWEEN now() - interval '10 seconds' AND now() + interval '10 seconds' AND $2`, [at(minute), true]); return mails.length; };
  for (const [index, kind] of (['DOWN', 'UP', 'DOWN', 'UP'] as const).entries()) { await tell(kind, 'a', index); expect(await run(index)).toBe(index + 1); }
  await tell('DOWN', 'a', 4); await tell('UP', 'a', 4.5);
  expect([await run(5), await run(7.9)]).toEqual([4, 4]);
  expect(await run(9)).toBe(5);
  expect(mails.at(-1)).toMatchObject({ subject: '2 messages: a UP' });
  await tell('DOWN', 'a', 9.5);
  expect(await run(10)).toBe(5);
  await tell('DOWN', 'b', 10.1);
  expect(await run(10.6)).toBe(5);
  expect(await run(11.2)).toBe(6);
  expect(mails.at(-1)!.subject).toBe('2 messages: b DOWN');
  expect((await deliveries()).filter(({ deliveryStatus }) => deliveryStatus === 'WAITING')).toEqual([]);
}, 30_000);
