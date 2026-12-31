// @vitest-environment node
import { expect, it } from 'vitest';
import { advanceHost, judgeHost, type Past } from './host.decide';
import { rulesFor, shownValue, titleOfTopic, topicOf, topicsIn } from './host.topics';
import { HostReportSchema, type HostReportInput } from './host.types';

const now = new Date('2026-06-01T12:00:00Z');
const report = (more: Record<string, unknown> = {}): HostReportInput => HostReportSchema.parse({ at: now.toISOString(), values: {}, items: [], ...more });
const past = (more: Partial<Past> = {}): Past => ({ range: async () => null, growth: async () => ({ quick: null, steady: null }), usual: async () => null, restarts: async () => null, ...more });
const judge = async (topic: string, one: HostReportInput, before = past(), isTold = false, own = {}) => { const { verdict, unknown } = await judgeHost(topic, one, own, before, isTold, now); return verdict ? [verdict.result, verdict.detail] : unknown!.reason; };

it('looks ahead: a disk that fills up is told before it is full', async () => {
  const disk = (value: number) => report({ values: { 'disk:/': value } });
  expect(await judge('DISKS', disk(60))).toEqual(['OK', null]);
  expect(await judge('DISKS', disk(91))).toEqual(['SLOW', 'Full: /: 91%']);
  expect(await judge('DISKS', disk(98))).toEqual(['FAILED', 'Full: /: 98%']);
  // One percent a minute.
  const fast = past({ growth: async () => ({ quick: 1 / 60, steady: null }) });
  expect(await judge('DISKS', disk(80), fast)).toEqual(['FAILED', '/ is full in 20 minutes if this goes on, now 80%']);
  expect(await judge('DISKS', disk(40), fast)).toEqual(['OK', null]);
  expect(await judge('DISKS', disk(70), past({ growth: async () => ({ quick: null, steady: 15 / 86_400 }) }))).toEqual(['SLOW', '/ is full in 2 days if this goes on, now 70%']);
  // Once told, it has to become a little better before it counts as well.
  expect((await judge('DISKS', disk(88)))[0]).toBe('OK');
  expect((await judge('DISKS', disk(88), past(), true))[0]).toBe('SLOW');
  expect((await judge('DISKS', disk(95), past(), false, { 'disk:/': { warn: null, bad: 99 } }))[0]).toBe('OK');
});

it('a moment without memory is nothing, ten minutes are', async () => {
  const full = report({ values: { mem: 98 }, busiest: { memory: [['java', 900]], cpu: [] } });
  expect((await judge('MEMORY', full))[0]).toBe('OK');
  expect((await judge('MEMORY', full, past({ range: async () => ({ min: 40, max: 98 }) })))[0]).toBe('OK');
  expect(await judge('MEMORY', full, past({ range: async () => ({ min: 97.5, max: 98 }) }))).toEqual(['FAILED', 'Memory in use: 98% for 10 minutes. Most by: java 900 MB']);
});

it('services, units, power, hardware and updates', async () => {
  const item = (kind: string, name: string, values = {}, problem: string | null = null) => ({ kind, name, problem, values });
  expect(await judge('service postgresql 5432', report({ items: [item('postgresql', '5432', { connectionsPercent: 96 })] }))).toEqual(['FAILED', 'Connections in use: 96%']);
  expect(await judge('service postgresql 5432', report({ items: [item('postgresql', '5432', {}, 'sorry, too many clients already')] }))).toEqual(['FAILED', 'sorry, too many clients already']);
  expect(await judge('service peer wg0 AbCd1234', report({ hasRoot: true, items: [item('peer', 'wg0 AbCd1234', { handshake: 300 })] }))).toEqual(['FAILED', 'Last greeting: 5 minutes']);
  expect(await judge('service peer wg0 AbCd1234', report({ hasRoot: true }))).toEqual(['FAILED', 'It is not there any more']);
  // The part that reads it does not run: that says nothing about the peer.
  expect(await judge('service peer wg0 AbCd1234', report())).toBe('NO_REPORT');
  expect(await judge('service openvpn server', report({ hasRoot: true, items: [item('openvpn', 'server', { certDays: 10 })] }))).toEqual(['SLOW', 'Its certificate ends in: 10 days']);
  expect((await judge('unit app', report({ units: { app: ['running', 0, 50] } })))[0]).toBe('OK');
  expect(await judge('unit app', report({ units: { app: ['inactive', 0, null] } }))).toEqual(['FAILED', 'It is "inactive"']);
  expect(await judge('UNITS', report({ units: { app: ['running', 9, 50], db: ['failed', 0, null] } }), past({ restarts: async () => ({ app: 5 }) }))).toEqual(['FAILED', 'db failed; app was started again 4 times in 10 minutes']);
  expect((await judge('UNITS', report({ units: { app: ['running', 9, 50] } })))[0]).toBe('OK');
  expect(await judge('POWER', report({ values: { battery: 90, onBattery: 1 } }))).toEqual(['SLOW', 'Runs on battery: 1; Battery at 90%']);
  expect((await judge('POWER', report({ values: { battery: 10, onBattery: 1 } })))[0]).toBe('FAILED');
  expect(await judge('POWER', report({ values: { battery: 90, onBattery: 1, batteryLeft: 5_400 } }))).toEqual(['SLOW', 'Runs on battery: 1; Battery at 90%, for about 90 minutes']);
  expect(await judge('POWER', report({ values: { battery: 60, onBattery: 1, batteryLeft: 300 } }))).toEqual(['FAILED', 'The battery lasts for: 5 minutes; Runs on battery: 1; Battery at 60%']);
  expect((await judge('POWER', report({ values: { battery: 10, onBattery: 0 } })))[0]).toBe('OK');
  expect(await judge('HARDWARE', report({ hardware: ['/dev/sda expects to fail soon'] }))).toEqual(['FAILED', '/dev/sda expects to fail soon']);
  expect(await judge('UPDATES', report({ values: { security: 0 }, restartSince: '2026-05-20T12:00:00Z', about: { hostname: 'a', os: 'Debian 11', osId: 'debian', osVersion: '11', kernel: '', machine: '', cpus: 1, memory: 1, addresses: [] } }))).toEqual(['SLOW', 'It has needed a restart for 12 days']);
});

it('one report can be a mistake, two are not', () => {
  const step = (state: 'UP' | 'SUSPECT' | 'DOWN' | 'SLOW', streak: number, result: 'OK' | 'SLOW' | 'FAILED', isSure = false) => { const next = advanceHost({ state, streak }, result, isSure); return [next.state, next.streak]; };
  expect(step('UP', 0, 'FAILED')).toEqual(['SUSPECT', 1]);
  expect(step('SUSPECT', 1, 'FAILED')).toEqual(['DOWN', 0]);
  expect(step('UP', 0, 'FAILED', true)).toEqual(['DOWN', 0]);
  expect(step('DOWN', 0, 'OK')).toEqual(['DOWN', 1]);
  expect(step('DOWN', 1, 'OK')).toEqual(['UP', 0]);
  expect(step('DOWN', 1, 'FAILED')).toEqual(['DOWN', 0]);
  expect(step('UP', 0, 'SLOW', true)).toEqual(['SLOW', 0]);
});

it('knows its topics', () => {
  expect(['DISKS', 'unit my app', 'service peer wg0 AbCd1234', 'service nginx nginx'].map(titleOfTopic)).toEqual(['Disks', 'my app', 'WireGuard peer wg0 AbCd1234', 'nginx']);
  expect(['constructor', 'service constructor x', 'service nginx', ''].map(topicOf)).toEqual([null, null, null, null]);
  expect(topicsIn(report({ values: { 'disk:/': 1, mem: 1, cpu: 1 }, units: { a: ['running', 0, null] } }))).toEqual(['REPORTS', 'DISKS', 'MEMORY', 'LOAD', 'UNITS']);
  expect(rulesFor('service backup /srv/b', report({ items: [{ kind: 'backup', name: '/srv/b', problem: null, values: { age: 5, size: 7 } }] }), { age: { warn: 60, bad: null } }).map(({ key, warn, bad }) => [key, warn, bad])).toEqual([['backup /srv/b/age', 60, undefined], ['backup /srv/b/size', undefined, undefined]]);
  expect([shownValue(1_610_612_736, 'B'), shownValue(90_000, 's'), shownValue(12.34, '%'), shownValue(0, 'B/s'), shownValue(5, 'days')]).toEqual(['1.5 GB', '25 hours', '12.3%', '0 B/s', '5 days']);
});

it('an unusual jump of what the firewall refuses', async () => {
  const refused = (perSecond: number) => report({ hasRoot: true, items: [{ kind: 'refused', name: 'packets', problem: null, values: { refused: perSecond } }] });
  const usual = (middle: number | null, least: number) => past({ usual: async () => middle, range: async () => ({ min: least, max: least }) });
  expect(await judge('service refused packets', refused(20), usual(0.5, 15))).toEqual(['SLOW', 'Refused by the firewall: 20/s, usually 0.5/s']);
  expect((await judge('service refused packets', refused(20), usual(0.5, 0.4)))[0]).toBe('OK');
  expect((await judge('service refused packets', refused(20), usual(null, 15)))[0]).toBe('OK');
  expect((await judge('service refused packets', refused(0.5), usual(0.001, 0.5)))[0]).toBe('OK');
});

it('a hole counts after a day, and which programs they are stays in the panel', async () => {
  const holes = (minutes: number) => judge('HOLES', report({ values: { holes: 1, old: 0 }, holes: ['nginx: libssl3'] }), past({ range: async (_, wanted) => (wanted <= minutes ? { min: 1, max: 1 } : null) }));
  expect((await holes(600))[0]).toBe('OK');
  expect(await holes(1_440)).toEqual(['SLOW', 'Programs that others reach, and a repair waits: 1 for 24 hours. Which ones is in the panel']);
  const failed = (count: number) => judge('service logins logins', report({ hasRoot: true, items: [{ kind: 'logins', name: 'logins', problem: null, values: { failed: count } }] }), past({ usual: async () => 3, range: async () => ({ min: count, max: count }) }));
  expect([(await failed(150))[0], await failed(400)]).toEqual(['OK', ['SLOW', 'Refused in the last hour: 400, usually 3']]);
});

it('what could not be read in time is not known, and not gone', async () => {
  const late = (...unread: string[]) => report({ hasRoot: true, unread });
  for (const topic of ['service nginx nginx', 'unit app', 'UNITS']) expect(await judge(topic, late('units: Slow'))).toBe('NO_REPORT');
  expect(await judge('service peer wg0 AbCd1234', late('wireguard: Slow'))).toBe('NO_REPORT');
  expect(await judge('service container docker web', late('docker: Slow'))).toBe('NO_REPORT');
  // Something else that could not be read says nothing about these.
  expect(await judge('service nginx nginx', late('wireguard: Slow'))).toEqual(['FAILED', 'It is not there any more']);
  expect(await judge('unit app', late('docker: Slow'))).toEqual(['FAILED', 'It does not run']);
  // What a kept answer says still counts.
  expect(await judge('unit app', report({ unread: ['units: Slow'], units: { app: ['failed', 0, null] } }))).toEqual(['FAILED', 'It is "failed"']);
});
