import { expect, it } from 'vitest';
import type { HostReportInput } from '@/modules/host/host.types';
import { buildMap, type KnownHost, type KnownWatch } from './map.build';

const watch = (watchId: string, siteId: string, change: Partial<KnownWatch> = {}): KnownWatch => ({
  watchId, siteId, name: 'Is it up?', host: `${siteId}.example`, hostId: null, serverAddress: null, dependsOnId: null, endsAt: null, health: null, fact: null, watchKind: 'HTTP', watchState: 'UP', isPaused: false, isMeasured: true, lastReason: null, ...change,
});
const item = (kind: string, name: string, problem: string | null = null) => ({ kind, name, problem, values: {}, info: {} });
const health = (hostId: string, topic: string) => ({ hostId, topic, limits: {}, ignored: [], addresses: [] });
const host = (hostId: string, addresses: string[], items: ReturnType<typeof item>[] = []): KnownHost => ({
  hostId, name: hostId, address: null, seenAt: null, about: { hostname: hostId, os: 'Debian', osId: 'debian', osVersion: '13', kernel: '6', machine: 'none', cpus: 1, memory: 1, addresses }, latest: { items } as unknown as HostReportInput,
});

it('puts everything where it runs: by its address, by hand, or elsewhere', () => {
  const hosts = [host('one', ['192.0.2.1', '172.17.0.1'], [item('postgresql', '5432'), item('container', 'shop'), item('backup', 'nightly', 'Too old'), item('cron', 'jobs')]), host('two', ['192.0.2.2', '172.17.0.1'])];
  const view = buildMap(hosts, [{ siteId: 'one-site', name: 'one', hostId: null }, { siteId: 'shop', name: 'Shop', hostId: null }, { siteId: 'behind', name: 'Behind', hostId: 'two' }, { siteId: 'far', name: 'Far', hostId: null }, { siteId: 'bridge', name: 'Bridge', hostId: null }], [
    watch('reports', 'one-site', { watchKind: 'HOST', hostId: 'one', health: health('one', 'REPORTS') }), watch('pg', 'one-site', { watchKind: 'HOST', hostId: 'one', watchState: 'DOWN', health: health('one', 'service postgresql 5432') }),
    watch('gone', 'one-site', { watchKind: 'HOST', hostId: 'one', watchState: 'DOWN', health: health('one', 'service container old') }), watch('unit', 'one-site', { watchKind: 'HOST', hostId: 'one', health: health('one', 'unit app.service') }),
    watch('up', 'shop', { serverAddress: '192.0.2.1' }), watch('name', 'shop', { watchKind: 'DOMAIN', endsAt: new Date('2030-01-01T00:00:00Z') }), watch('cert', 'shop', { watchKind: 'CERTIFICATE', endsAt: new Date('2029-01-01T00:00:00Z'), watchState: 'SLOW' }),
    watch('cf', 'behind', { serverAddress: '203.0.113.9', dependsOnId: 'up' }), watch('x', 'far', { serverAddress: '203.0.113.9' }), watch('b', 'bridge', { serverAddress: '172.17.0.1' }),
  ], [{ domains: [{ name: 'shop.example', project: 'web-shop' }], deployments: [] }]);
  const [one, two] = view.hosts;
  expect(one!.sites).toEqual([expect.objectContaining({ name: 'Shop', placedBy: 'ADDRESS', project: 'web-shop', watchId: 'cert', names: [{ host: 'shop.example', certificateEndsAt: '2029-01-01T00:00:00.000Z', registrationEndsAt: '2030-01-01T00:00:00.000Z' }] })]);
  expect(one!.standing!.watchState).toBe('DOWN');
  expect(one!.parts.databases).toEqual([expect.objectContaining({ name: 'PostgreSQL 5432', watchId: 'pg' })]);
  expect(one!.parts.containers.map(({ name, watchId }) => [name, watchId])).toEqual([['Container old', 'gone'], ['shop', null]]);
  expect(one!.parts.backups).toEqual([{ name: 'nightly', watchId: null, standing: null, problem: 'Too old' }]);
  expect(one!.parts.services.map(({ name }) => name)).toEqual(['app.service']);
  expect(two!.sites).toEqual([expect.objectContaining({ name: 'Behind', placedBy: 'HAND', dependsOn: ['Shop: Is it up?'] })]);
  // An address that two servers have says nothing.
  expect(view.elsewhere.map(({ name }) => name)).toEqual(['Bridge', 'Far']);
});
