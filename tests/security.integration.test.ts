import { expect, it } from 'vitest';
import { hashToken } from '@/libs/crypto';
import { systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import EventService from '@/modules/event/event.service';
import HostService from '@/modules/host/host.service';
import HostStateService from '@/modules/host/host.state.service';
import { AgreeDTO, ReportsDTO, type Lines, type LoginEvent } from '@/modules/host/host.types';
import { tellWeek } from '@/modules/host/host.weekly';
import IncidentService from '@/modules/incident/incident.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import { createAdmin } from './user';

const [MINUTE, DAY] = [60_000, 86_400_000];
const USUAL: Record<string, Lines> = {
  ACCOUNTS: { root: 'is root, may sign in, in root, no password' }, KEYS: { 'SHA256:one of root': 'ssh-ed25519' }, SUDO: { '%sudo ALL=(ALL:ALL) ALL': '' },
  JOBS: { 'apt-daily.timer': 'of the package apt: OnCalendar=*-*-* 06,18:00:00' }, STARTS: { 'ssh.service': 'of the package openssh-server' }, FILES: { '/etc/ssh/sshd_config': 'as in its package openssh-server, root 644' },
};
const login = (at: number, change: Partial<LoginEvent> = {}): LoginEvent => {
  const one = { at: new Date(at).toISOString(), kind: 'LOGIN' as const, account: 'root', how: 'key', key: 'SHA256:one', network: '192.0.2.0/24', ...change };
  return { ...one, id: hashToken(JSON.stringify([{ ...one, at: 0 }, Math.floor(at / 3_600_000)])).slice(0, 32) };
};

async function world(createdAt: number) {
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com', isSlowed: false }), userId);
  await CheckService.keepDays();
  const { hostId } = await HostService.add({ name: 'one', tags: [] }, userId, new Date(createdAt));
  const keeper = new WatchKeeper(new AbortController().signal);
  const report = async (now: number, { states = {}, events = [], upSince = '2026-01-01T00:00:00Z', values = {}, ...more }: { states?: Record<string, Lines>; events?: LoginEvent[]; upSince?: string; values?: Record<string, number>; holes?: string[] } = {}): Promise<void> => {
    const at = new Date(now).toISOString();
    const told = Object.fromEntries(Object.entries({ ...USUAL, ...states }).map(([topic, lines]) => [topic, { hash: hashToken(JSON.stringify(Object.entries(lines).sort())), lines }]));
    await HostService.receive(hostId, ReportsDTO.parse({ version: 1, agent: '0.1.0', now: at, reports: [{ at, upSince, values: { cpu: 1, ...values }, items: [], hasRoot: true, states: told, events, ...more }] }), '198.51.100.7', new Date(now));
    for (let i = 0; i < 4; i++) await keeper.round(new Date(now));
    await keeper.settled();
  };
  const standing = async (topic: string) => { const { watchState, lastDetail } = (await (await systemRepository(Watch)).findBy({ hostId })).find(({ health }) => health!.topic === topic)!; return [watchState, lastDetail]; };
  const messages = async () => (await (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } })).map(({ deliveryKind, subject, text }) => [deliveryKind, `${subject}\n${text}`] as [string, string]);
  return { userId, hostId, report, standing, messages };
}

it('a new network, a new key and a new account are told with the first report, and the usual logins are not', async () => {
  let now = Date.now() - 3 * 3_600_000;
  const { userId, hostId, report, standing, messages } = await world(now);
  await report(now, { events: [login(now - 5 * 3_600_000)] });
  expect(await standing('LOGINS')).toEqual(['UP', null]);
  // Known, and told twice by the agent.
  const usual = login(now += MINUTE);
  await report(now, { events: [usual] });
  await report(now += MINUTE, { events: [usual] });
  expect(await standing('LOGINS')).toEqual(['UP', null]);
  expect((await EventService.list(hostId)).map(({ text, isNew }) => [text, isNew])).toEqual([['root came in from 192.0.2.0/24, by key SHA256:one', false], ['root came in from 192.0.2.0/24, by key SHA256:one', false]]);
  const agree = async (topic: string) => HostStateService.agree(hostId, AgreeDTO.parse({ topic, hash: (await HostStateService.list(hostId, topic, userId))[0]!.hash, note: 'on a journey' }), userId);
  for (const [change, words] of [[{ network: '203.0.113.0/24' }, 'From 203.0.113.0/24'], [{ key: 'SHA256:two' }, 'SHA256:two for root'], [{ account: 'eve' }, 'Account eve; Never seen before: SHA256:one for eve'], [{ kind: 'ROOT', account: 'eve', how: 'sudo', key: '', network: '' }, 'eve as root']] as [Partial<LoginEvent>, string][]) {
    await report(now += MINUTE, { events: [login(now, change)] });
    expect(await standing('LOGINS')).toEqual(['DOWN', `Never seen before: ${words}`]);
    await agree('LOGINS');
    await report(now += MINUTE);
    expect((await standing('LOGINS'))[0]).toBe('UP');
  }
  expect((await EventService.list(hostId)).filter(({ isNew }) => isNew)).toHaveLength(4);
  // A second new one while the first is still open is told too.
  await report(now += MINUTE, { events: [login(now, { network: '198.51.100.0/24' })] });
  await IncidentService.round(new Date(Date.now() + 5 * MINUTE));
  await report(now += MINUTE, { events: [login(now, { network: '100.64.1.0/24' })] });
  expect((await messages()).map(([kind]) => kind).sort()).toEqual(['ATTENTION', 'DOWN']);
  expect((await messages()).find(([kind]) => kind === 'DOWN')![1]).toMatch(/^one is in trouble\n/);
  expect((await messages()).find(([kind]) => kind === 'ATTENTION')![1]).toContain('From 100.64.1.0/24');
}, 30_000);

it('somebody who wants to stay is noticed: an account, a key, a rule, a job, a unit, a file', async () => {
  let now = Date.now() - 3 * 3_600_000;
  const { report, standing } = await world(now);
  await report(now);
  const change: Record<string, [Lines, string]> = {
    ACCOUNTS: [{ toor: 'is root, may sign in' }, 'New: toor (is root, may sign in)'], KEYS: [{ 'SHA256:evil of root': 'ssh-rsa' }, '1 new key for root'], SUDO: [{ 'www ALL=(ALL) NOPASSWD: ALL': '' }, '1 new rule'],
    JOBS: [{ '* * * * * as root: /tmp/x (0a1b2c)': 'in /etc/cron.d/x' }, 'New: * * * * * as root: /tmp/x (0a1b2c)'], STARTS: [{ 'x.service': 'own (12345678)' }, 'New: x.service'], FILES: [{ '/etc/ssh/sshd_config': '0123456789ab, root 644' }, 'Changed: /etc/ssh/sshd_config'],
  };
  await report(now += MINUTE, { states: Object.fromEntries(Object.entries(change).map(([topic, [lines]]) => [topic, { ...USUAL[topic], ...lines }])) });
  for (const [topic, [, words]] of Object.entries(change)) expect(await standing(topic)).toEqual(['DOWN', words]);
}, 30_000);

it('an ordinary week with updates and a restart sends one message: the look back on Monday', async () => {
  // A Monday at 10 in the summer, so that nine o'clock on the clock of the tests lies in the round of the day.
  const monday = Date.UTC(2030, 5, 10, 8);
  const { userId, hostId, report, messages, standing } = await world(monday - 8 * DAY);
  for (let day = 0; day < 9; day++) await CheckService.keepDays(new Date(monday - day * DAY));
  await report(monday - 7 * DAY + MINUTE, { events: [login(monday - 7 * DAY)] });
  for (const { topic, hash } of await HostStateService.list(hostId, null, userId)) await HostStateService.agree(hostId, AgreeDTO.parse({ topic, hash }), userId, new Date(monday - 6.5 * DAY));
  for (let day = 6; day > 0; day--) {
    const at = monday - day * DAY;
    // The night: updates wait, are installed, and the server starts again on one of the days.
    await report(at, { values: { security: 2, updates: 5, holes: 1, old: 0 }, holes: ['sshd: libssl3'], events: [login(at)], upSince: day > 3 ? '2026-01-01T00:00:00Z' : new Date(monday - 3 * DAY - 30_000).toISOString() });
    await report(at + 60 * MINUTE, { values: { security: 0, updates: 0, holes: 0, old: 0 }, upSince: day > 3 ? '2026-01-01T00:00:00Z' : new Date(monday - 3 * DAY - 30_000).toISOString() });
    await IncidentService.round(new Date(at + 61 * MINUTE));
  }
  expect(await standing('LOGINS')).toEqual(['UP', null]);
  expect(await messages()).toEqual([]);
  await tellWeek(new Date(monday + 2 * 3_600_000));
  await tellWeek(new Date(monday + 3 * 3_600_000));
  const all = await messages();
  expect(all).toHaveLength(1);
  expect(all[0]).toEqual(['WEEKLY', expect.stringContaining('Your servers this week: nothing open')]);
  expect(all[0]![1]).toContain('- one: 6 logins\n- one: started once');
  expect(all[0]![1]).toContain('- one: Accounts: Owner agreed to a change');
}, 40_000);
