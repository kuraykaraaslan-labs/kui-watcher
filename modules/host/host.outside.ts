import 'server-only';
import { createHash } from 'node:crypto';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource } from '@/libs/typeorm';
import { tryPorts } from '@/modules/fetcher/fetcher.client';
import { Watch } from '@/modules/watch/entities/Watch';
import { AgreedState } from './entities/AgreedState';
import { Host } from './entities/Host';
import { HostState } from './entities/HostState';
import HostMessages from './host.messages';
import { keepState } from './host.state.keeper';
import type { Lines } from './host.types';

/** `next`: the port that all of them have been tried up to, while that is going on. `found`: open ones, by address. `problems`: by address. */
export type Scan = { quickAt: string | null; nightOf: string | null; next: { address: string; port: number } | null; found: Record<string, number[]>; problems: Record<string, string> };

const HOUR_MS = 3_600_000;
const LAST_PORT = 65_535;
/** So many in one go, some seconds long. With the pause between them all ports of an address take about half an hour. */
const AT_A_TIME = 500;
const MOST_OPEN = 300;
/** All ports are tried after this hour of the owner's clock. */
const NIGHT_HOUR = 1;
/** What is usually left open by mistake, or attacked first. */
const USUAL = [20, 21, 22, 23, 25, 53, 80, 81, 88, 110, 111, 135, 139, 143, 161, 179, 389, 443, 445, 465, 500, 514, 548, 554, 587, 631, 636, 853, 873, 990, 993, 995, 1080, 1194, 1433, 1521, 1723, 1883, 2019, 2049, 2082, 2083, 2181, 2222, 2375, 2376, 2379, 2380,
  3000, 3001, 3128, 3306, 3389, 3500, 4000, 4369, 4444, 5000, 5001, 5060, 5173, 5353, 5432, 5433, 5601, 5672, 5900, 5901, 5984, 6000, 6379, 6443, 6881, 7000, 7001, 7070, 7443, 7474, 7687, 8000, 8001, 8008, 8080, 8081, 8086, 8088, 8089, 8096, 8123, 8181, 8200, 8333, 8443, 8500, 8545, 8888,
  9000, 9001, 9042, 9090, 9091, 9092, 9100, 9200, 9300, 9418, 9443, 9999, 10000, 10250, 11211, 11434, 15672, 19999, 25565, 27017, 27018, 32400, 50000, 51820];

export const hashOf = (lines: Lines): string => createHash('sha256').update(JSON.stringify(Object.entries(lines).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex').slice(0, 32);
const linesOf = (found: Record<string, number[]>): Lines => Object.fromEntries(Object.entries(found).flatMap(([address, ports]) => [...ports].sort((a, b) => a - b).map((port) => [`TCP ${port} on ${address}`, ''])));
const portsIn = (lines: Lines, address?: string): number[] => Object.keys(lines).flatMap((name) => { const [, port, where] = /^TCP (\d+) on (.+)$/.exec(name) ?? []; return port && (address === undefined || where === address) ? [Number(port)] : []; });
/** An address is tried only if the owner chose it and the server itself has shown that it is its own. */
export const isIts = ({ about, address }: Pick<Host, 'about' | 'address'>, wanted: string): boolean => address === wanted || (about?.addresses.includes(wanted) ?? false);
const EMPTY: Scan = { quickAt: null, nightOf: null, next: null, found: {}, problems: {} };

function clockOf(now: Date): { day: string; hour: number } {
  const [day, hour] = now.toLocaleString('sv-SE', { timeZone: serverEnv().TIME_ZONE }).split(' ') as [string, string];
  return { day, hour: Number(hour.slice(0, 2)) };
}

/** One step for each server that is looked at from outside. The worker comes by every few seconds. */
export async function lookFromOutside(now = new Date(), stopped?: AbortSignal): Promise<void> {
  const manager = (await systemDataSource()).manager;
  const watches = await manager.createQueryBuilder(Watch, 'watch').where(`"watch"."watchKind" = 'HOST' AND "watch"."health"->>'topic' = 'OUTSIDE' AND NOT "watch"."isPaused"`).getMany();
  for (const watch of watches) {
    const hostId = watch.hostId!;
    const [host, state] = [await manager.findOneByOrFail(Host, { hostId }), await manager.findOneBy(HostState, { hostId, topic: 'OUTSIDE' })];
    const chosen = watch.health!.addresses;
    const addresses = chosen.filter((address) => isIts(host, address));
    const scan: Scan = structuredClone(state?.scan ?? EMPTY);
    scan.found = Object.fromEntries(Object.entries(scan.found).filter(([address]) => addresses.includes(address)));
    scan.problems = Object.fromEntries(chosen.flatMap((address) => (addresses.includes(address) ? (scan.problems[address] && scan.problems[address] !== HostMessages.GONE_ADDRESS ? [[address, scan.problems[address]!]] : []) : [[address, HostMessages.GONE_ADDRESS]])));
    const { day, hour } = clockOf(now);
    if (scan.next && !addresses.includes(scan.next.address)) scan.next = addresses[0] ? { address: addresses[0], port: 1 } : null;
    // One that was added has never been tried whole.
    if (!scan.next && addresses[0] && (scan.nightOf === null || (scan.nightOf !== day && hour >= NIGHT_HOUR))) { scan.next = { address: addresses[0], port: 1 }; scan.nightOf = day; }

    const ask = async (address: string, ports: number[], tries: number): Promise<void> => {
      const answer = await tryPorts({ address, ports, tries }, stopped);
      if (!answer.isReachable) { scan.problems[address] = HostMessages.NO_WAY; return; }
      if (answer.open.length > MOST_OPEN) { scan.problems[address] = HostMessages.ALL_OPEN; return; }
      delete scan.problems[address];
      scan.found[address] = [...(scan.found[address] ?? []).filter((port) => !ports.includes(port)), ...answer.open];
    };
    const isQuick = !scan.quickAt || now.getTime() - Date.parse(scan.quickAt) >= HOUR_MS;
    let isWhole = false;
    if (isQuick) {
      const [listening, agreed] = [await manager.findOneBy(HostState, { hostId, topic: 'LISTENING' }), await manager.findOne(AgreedState, { where: { hostId, topic: 'OUTSIDE' }, order: { agreedAt: 'DESC' } })];
      for (const address of addresses) {
        const ports = new Set([...USUAL, ...(scan.found[address] ?? []), ...portsIn(agreed?.lines ?? {}, address), ...portsIn(listening?.lines ?? {})]);
        // Twice, so that one lost packet does not close a port.
        await ask(address, [...ports].slice(0, 1_000), 2);
      }
      scan.quickAt = now.toISOString();
    } else if (scan.next) {
      const { address, port } = scan.next;
      const last = Math.min(LAST_PORT, port + AT_A_TIME - 1);
      await ask(address, Array.from({ length: last - port + 1 }, (_, i) => port + i), 1);
      const following = addresses[addresses.indexOf(address) + 1];
      const isOver = last === LAST_PORT || scan.problems[address] !== undefined;
      scan.next = !isOver ? { address, port: last + 1 } : following ? { address: following, port: 1 } : null;
      isWhole = scan.next === null;
    } else continue;
    if (stopped?.aborted) return;

    await manager.transaction(async (inside) => {
      // Changed or removed meanwhile: begin again with what is wanted now.
      const same = await inside.findOne(Watch, { where: { watchId: watch.watchId }, lock: { mode: 'pessimistic_write' } });
      if (!same || same.health!.addresses.join() !== chosen.join()) return;
      await inside.upsert(HostState, { hostId, topic: 'OUTSIDE', scan }, ['hostId', 'topic']);
      // Before all ports were tried once there is nothing to agree to. What cannot be tried says nothing.
      if ((!state?.seenAt && !isWhole) || addresses.every((address) => scan.problems[address])) return;
      const lines = linesOf(scan.found);
      const before = state?.hash;
      await keepState(inside, hostId, 'OUTSIDE', { hash: hashOf(lines), lines }, now);
      if (before !== hashOf(lines)) await inside.query('UPDATE "watch" SET "nextCheckAt" = $2 WHERE "watchId" = $1 AND "leaseId" IS NULL', [watch.watchId, now]);
    });
  }
}
