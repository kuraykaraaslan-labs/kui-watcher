import { expect, it } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { dayOf } from '@/modules/contract/contract.dates';
import ContractService from '@/modules/contract/contract.service';
import { ContractDTO } from '@/modules/contract/contract.types';
import { Deployed } from '@/modules/deployer/entities/Deployed';
import { Deployer } from '@/modules/deployer/entities/Deployer';
import HostService from '@/modules/host/host.service';
import { ReportsDTO } from '@/modules/host/host.types';
import { Incident } from '@/modules/incident/entities/Incident';
import IncidentService from '@/modules/incident/incident.service';
import MapService from '@/modules/map/map.service';
import { tellMorning } from '@/modules/overview/overview.morning';
import OverviewService from '@/modules/overview/overview.service';
import SearchService from '@/modules/search/search.service';
import { SiteDTO } from '@/modules/site/site.dto';
import SiteService from '@/modules/site/site.service';
import { ListTimelineDTO } from '@/modules/timeline/timeline.types';
import TimelineService from '@/modules/timeline/timeline.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import { createAdmin } from './user';
import { add } from './world';

const [MINUTE, DAY] = [60_000, 86_400_000];

async function world(now: number) {
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com', isSlowed: false }), userId);
  await CheckService.keepDays(new Date(now));
  const { hostId } = await HostService.add({ name: 'one', tags: [] }, userId, new Date(now));
  const keeper = new WatchKeeper(new AbortController().signal);
  const report = async (at: number, more: Record<string, unknown> = {}): Promise<void> => {
    const time = new Date(at).toISOString();
    await HostService.receive(hostId, ReportsDTO.parse({ version: 1, agent: '0.1.0', now: time, reports: [{ at: time, upSince: '2026-01-01T00:00:00Z', values: { cpu: 1, 'disk:/': 40 }, items: [{ kind: 'postgresql', name: '5432', problem: null, values: {}, info: {} }], hasRoot: true, about: { hostname: 'one', os: 'Debian 13', osId: 'debian', osVersion: '13', kernel: '6', machine: 'none', cpus: 1, memory: 1e9, addresses: ['198.51.100.7'] },
      states: { LISTENING: { hash: 'a', lines: { 'TCP 5432 on 127.0.0.1': 'postgres', 'TCP 22 on all addresses': 'sshd' } } }, ...more }] }), '198.51.100.7', new Date(at));
    for (let i = 0; i < 4; i++) await keeper.round(new Date(at));
    await keeper.settled();
  };
  const watches = await systemRepository(Watch);
  const fail = async (watchId: string, at: number, detail = 'No answer') => (await systemDataSource()).transaction(async (manager) => {
    await manager.update(Watch, { watchId }, { watchState: 'DOWN', stateSince: new Date(at) });
    await IncidentService.wentDown(manager, await manager.findOneByOrFail(Watch, { watchId }), { since: new Date(at), reason: 'TIMEOUT', detail }, new Date(at));
  });
  const messages = async () => (await (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } })).map(({ deliveryKind, subject, text }) => ({ kind: deliveryKind, subject, text }));
  return { userId, hostId, report, watches, fail, messages };
}

it('an incident shows what happened just before it, and the message says what to do', async () => {
  const now = Date.now() - 60 * MINUTE;
  const { userId, hostId, report, watches, fail, messages } = await world(now);
  await report(now);
  const watchId = await add('https://shop.example/', { intervalSeconds: 60 });
  const { siteId } = await watches.findOneByOrFail({ watchId });
  await SiteService.change(siteId, SiteDTO.parse({ name: 'Shop', tags: [], hostId, steps: 'Restart the shop.\nThen call the shop owner.', notes: 'Runs since 2019' }), userId);
  // A change without them, as a program would send it, leaves them alone.
  await SiteService.change(siteId, SiteDTO.parse({ name: 'Shop', tags: ['own'] }), userId);
  expect(await SiteService.get(siteId)).toMatchObject({ hostId, steps: 'Restart the shop.\nThen call the shop owner.', tags: ['own'] });
  const { identifiers } = await (await systemRepository(Deployer)).insert({ name: 'deployer', url: 'https://deployer.example/', token: 'x' });
  const deployment = (number: number, at: number, project = 'blog') => ({ deployerId: identifiers[0]!.deployerId as string, project, number, status: 'READY' as const, commit: 'abcdef123456', message: 'Fix the cart', startedAt: new Date(at), finishedAt: new Date(at + 1_000) });
  await (await systemRepository(Deployed)).insert([deployment(1, now - 5 * MINUTE), deployment(2, now + 25 * MINUTE)]);
  await report(now + 29 * MINUTE, { upSince: new Date(now + 28 * MINUTE).toISOString() });
  await fail(watchId, now + 30 * MINUTE);
  await IncidentService.round(new Date(now + 31 * MINUTE));
  const [incident] = await (await systemRepository(Incident)).find();
  const details = await IncidentService.get(incident!.incidentId);
  expect(details.before.map(({ kind, place, text, isNear }) => [kind, place, text, isNear])).toEqual([['RESTART', 'one', 'The server started', true], ['DEPLOYMENT', 'blog', 'Deployment 2 is finished: abcdef1, Fix the cart', false]]);
  expect(details.help).toEqual([{ name: 'Shop', steps: 'Restart the shop.\nThen call the shop owner.', notes: 'Runs since 2019' }]);
  const [down] = await messages();
  expect(down).toMatchObject({ kind: 'DOWN', subject: 'Shop is down' });
  expect(down!.text).toContain('What to do (Shop):\nRestart the shop.\nThen call the shop owner.');
  expect(down!.text).not.toContain('2019');

  // The whole line, in pages of two, without a gap or a double.
  const whole = (await TimelineService.list(ListTimelineDTO.parse({}))).items.map(({ id }) => id);
  const paged: string[] = [];
  for (let before: string | null = null, first = true; first || before; first = false) { const page = await TimelineService.list(ListTimelineDTO.parse({ limit: 2, before })); paged.push(...page.items.map(({ id }) => id)); before = page.before; }
  expect(whole.length).toBeGreaterThanOrEqual(4);
  expect(paged).toEqual(whole);
  expect((await TimelineService.list(ListTimelineDTO.parse({ groups: 'deployments' }))).items).toHaveLength(2);
  expect((await TimelineService.list(ListTimelineDTO.parse({ hostId, groups: 'incidents' }))).items.map(({ place }) => place)).toContain('Shop');

  const found = async (words: string) => (await SearchService.find(words, userId)).map(({ group, title }) => `${group}: ${title}`);
  expect(await found('5432')).toEqual(expect.arrayContaining(['Services: one', 'Ports, rules, accounts and files: one']));
  expect(await found('198.51.100.7')).toEqual(['Servers: one']);
  expect(await found('shop.ex')).toEqual(expect.arrayContaining(['Sites: Shop: Up', 'Incidents: Shop: Up']));
  expect(await found('cart')).toEqual(['Deployments: blog 2', 'Deployments: blog 1']);
  // Signs of a pattern are only letters.
  expect(await found('%%')).toEqual([]);
  expect(await found('_____')).toEqual([]);
}, 30_000);

it('a site that was put on a server by hand is one incident with it', async () => {
  const now = Date.now() - 60 * MINUTE;
  const { userId, hostId, report, watches, fail } = await world(now);
  await report(now);
  const [here, there] = [await add('https://here.example/', { intervalSeconds: 60 }), await add('https://there.example/', { intervalSeconds: 60 })];
  const { siteId } = await watches.findOneByOrFail({ watchId: here });
  await SiteService.change(siteId, SiteDTO.parse({ name: 'Here', tags: [], hostId }), userId);
  expect((await MapService.get()).hosts[0]!.sites.map(({ name }) => name)).toEqual(['Here']);
  expect((await MapService.get()).elsewhere).toHaveLength(1);
  const reports = (await watches.findBy({ hostId })).find(({ health }) => health!.topic === 'REPORTS')!;
  await fail(reports.watchId, now + 10 * MINUTE);
  await IncidentService.round(new Date(now + 11 * MINUTE));
  await fail(here, now + 12 * MINUTE);
  await fail(there, now + 12 * MINUTE);
  const rows = await (await systemRepository(Incident)).find({ relations: { watches: true }, order: { openedAt: 'ASC' } });
  expect(rows.map((row) => row.watches.map(({ watchId }) => watchId).sort())).toEqual([[here, reports.watchId].sort(), [there]]);
  // Without the server the site is still there, only its place is not known.
  await HostService.remove(hostId, userId);
  expect((await SiteService.get(siteId)).hostId).toBeNull();
}, 30_000);

it('contracts: reminded once before each end, and the next end is counted from the first one', async () => {
  const now = new Date('2030-03-01T09:00:00Z');
  const { userId, messages } = await world(now.getTime());
  const contract = (change: object) => ContractService.add(ContractDTO.parse({ name: 'Server', provider: 'Somebody', price: '12,50', currency: 'eur', everyMonths: 1, endsAt: '2030-01-31', isRenewed: true, remindDays: 10, ...change }), userId);
  await contract({});
  await contract({ name: 'Domain', price: '', everyMonths: 12, endsAt: '2030-03-08' });
  await contract({ name: 'Old', isRenewed: false, everyMonths: '', price: '99', endsAt: '2029-01-01' });
  expect(await ContractService.list(now)).toMatchObject({ items: [{ name: 'Old', daysLeft: -424 }, { name: 'Domain', daysLeft: 7 }, { name: 'Server', endsAt: '2030-03-31', price: '12.50' }], perYear: [{ currency: 'EUR', amount: 150 }] });
  await ContractService.round(now);
  await ContractService.round(new Date(now.getTime() + MINUTE));
  expect((await messages()).map(({ kind }) => kind)).toEqual(['ENDING']);
  expect((await messages())[0]!.text).toContain('- Domain at Somebody renews in 7 days, on 2030-03-08');
  await ContractService.round(new Date('2030-03-22T09:00:00Z'));
  expect((await messages()).at(-1)!.subject).toBe('Server renews in 9 days');
  expect((await OverviewService.get(now)).attention.filter(({ href }) => href === '/contracts').map(({ title, detail }) => `${title}: ${detail}`)).toEqual(['Domain at Somebody: Renews in 7 days']);
  await expect(contract({})).rejects.toThrow('has this name already');
  expect(dayOf(now, 'UTC')).toBe('2030-03-01');
}, 30_000);

it('a mail in the morning only if there is something new, and nothing secret on the wall', async () => {
  // The tests run on the clock of UTC, so eight o'clock was two hours ago.
  const morning = Date.UTC(2030, 5, 12, 10);
  const { userId, report, fail, messages, watches } = await world(morning - 5 * DAY);
  await report(morning - 5 * DAY);
  const watchId = await add('https://shop.example/', { intervalSeconds: 60 });
  await (await systemDataSource()).query('UPDATE "agreed_state" SET "agreedBy" = $1', ['Owner']);
  const { siteId } = await watches.findOneByOrFail({ watchId });
  await SiteService.change(siteId, SiteDTO.parse({ name: 'Shop', tags: [] }), userId);
  await watches.updateAll({ watchState: 'UP', isMeasured: true, stateSince: new Date(morning - 5 * DAY) });
  expect(await OverviewService.get(new Date(morning))).toEqual({ watches: 1, servers: 1, attention: [], news: [] });
  await tellMorning(new Date(morning));
  expect(await messages()).toEqual([]);
  await watches.update({ watchId }, { watchState: 'SLOW', stateSince: new Date(morning + 10 * 3_600_000), lastDetail: '4000 ms' });
  await tellMorning(new Date(morning + DAY));
  await tellMorning(new Date(morning + DAY + MINUTE));
  expect((await messages()).map(({ kind, subject }) => [kind, subject])).toEqual([['MORNING', 'This morning: 1 to look at']]);
  expect((await messages())[0]!.text).toContain('- Shop: Up: Slow. 4000 ms (new)');
  // The same thing on the next day is no news.
  await tellMorning(new Date(morning + 2 * DAY));
  expect(await messages()).toHaveLength(1);
  await fail(watchId, morning + 2 * DAY + 60 * MINUTE, 'secret.internal');
  await tellMorning(new Date(morning + 3 * DAY));
  expect((await messages()).at(-1)).toMatchObject({ kind: 'MORNING', subject: 'This morning: 1 down' });
  const wall = JSON.stringify(await OverviewService.wall());
  expect(wall).toContain('Shop');
  expect(wall).not.toMatch(/https|example|198\.51|secret|4000|Debian|No answer/);
  await expect(SiteService.change(siteId, SiteDTO.parse({ name: 'x', tags: [], hostId: '00000000-0000-4000-8000-000000000000' }), userId)).rejects.toThrow('no longer exists');
}, 30_000);
