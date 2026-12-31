import 'server-only';
import { MoreThan, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { systemDataSource } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { User } from '@/modules/user/entities/User';
import { Watch } from '@/modules/watch/entities/Watch';
import { AgreedState } from './entities/AgreedState';
import { Host } from './entities/Host';
import { HostState } from './entities/HostState';
import HostMessages from './host.messages';
import { isIts } from './host.outside';
import { differenceOf, remarkFor } from './host.state';
import { STATES } from './host.topics';
import type { AgreeInput, HostStateRow, Lines } from './host.types';

const VERSIONS_SHOWN = 20;
const SEEN_AGAIN_MS = 3_600_000;

/** What the owner agreed to, how it is now, and what is between them. */
export default class HostStateService {
  /** Rules, ports and logins are what an attacker would like to know, so it is noted who looked, once an hour. */
  static async noteSeen(hostNames: string[], userId: string, now = new Date()): Promise<void> {
    const manager = (await systemDataSource()).manager;
    for (const target of new Set(hostNames)) if (!await manager.existsBy(AuditLog, { userId, action: 'SECURITY_SEEN', target, createdAt: MoreThan(new Date(now.getTime() - SEEN_AGAIN_MS)) })) await AuditLogService.record({ userId, action: 'SECURITY_SEEN', target });
  }

  static async list(hostId: string, topic: string | null, userId: string, now = new Date()): Promise<HostStateRow[]> {
    const manager = (await systemDataSource()).manager;
    const host = await this.find(manager, hostId);
    const states = await manager.findBy(HostState, { hostId });
    const watches = await manager.findBy(Watch, { hostId });
    await this.noteSeen([host.name], userId, now);
    const linesFor = (name: string): Lines => states.find((state) => state.topic === name)?.lines ?? {};
    const rows: HostStateRow[] = [];
    for (const name of Object.keys(STATES)) {
      const state = states.find((one) => one.topic === name);
      if (!state || (topic && topic !== name)) continue;
      const watch = watches.find(({ health }) => health!.topic === name);
      const versions = await manager.find(AgreedState, { where: { hostId, topic: name }, order: { agreedAt: 'DESC' }, take: VERSIONS_SHOWN + 1 });
      const [agreed] = versions;
      const said = ({ agreedAt, agreedBy, note }: AgreedState): { at: string; by: string | null; note: string } => ({ at: agreedAt.toISOString(), by: agreedBy, note });
      rows.push({
        topic: name, title: STATES[name]!.name, watchId: watch?.watchId ?? null, hash: state.hash, seenAt: state.seenAt?.toISOString() ?? null, lines: state.lines,
        problem: Object.entries(state.scan?.problems ?? {}).map(([address, problem]) => `${address}: ${problem}`).join('. ') || (watch && !watch.isMeasured ? watch.lastDetail : null),
        difference: differenceOf(agreed?.lines ?? state.lines, state.lines, watch?.health?.ignored), agreed: agreed ? said(agreed) : null,
        versions: versions.slice(0, VERSIONS_SHOWN).map((version, i) => ({ ...said(version), difference: differenceOf(versions[i + 1]?.lines ?? version.lines, version.lines) })),
        remarks: name === 'OUTSIDE' ? Object.fromEntries(Object.keys(state.lines).map((line) => [line, remarkFor(line, linesFor('LISTENING'), linesFor('FIREWALL'))])) : {},
      });
    }
    return rows;
  }

  /** "That was me": from now on it is right as it is. */
  static async agree(hostId: string, { topic, hash, note }: AgreeInput, userId: string, now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const host = await this.find(manager, hostId);
      const state = await manager.findOne(HostState, { where: { hostId, topic }, lock: { mode: 'pessimistic_write' } });
      if (!state?.seenAt || state.hash !== hash) throw new AppError(HostMessages.NOT_THIS_STATE, 409);
      const { name } = await manager.findOneByOrFail(User, { userId });
      await manager.insert(AgreedState, { hostId, topic, lines: state.lines, agreedAt: now, agreedBy: name, note });
      await manager.query(`UPDATE "watch" SET "nextCheckAt" = $3, "leaseId" = NULL, "leaseUntil" = NULL WHERE "hostId" = $1 AND "health"->>'topic' = $2 AND NOT "isPaused"`, [hostId, topic, now]);
      await AuditLogService.record({ userId, action: 'STATE_AGREED', target: `${host.name}: ${STATES[topic]!.name}`, detail: note || undefined }, manager);
    });
  }

  /** Only addresses that the server has shown to be its own. */
  static refuseForeign(host: Host, addresses: string[]): void {
    const foreign = addresses.find((address) => !isIts(host, address));
    if (foreign) throw new AppError(HostMessages.NOT_ITS_ADDRESS(foreign), 409);
  }

  private static async find(manager: EntityManager, hostId: string): Promise<Host> {
    const host = await manager.findOneBy(Host, { hostId });
    if (!host) throw new AppError(HostMessages.NOT_FOUND, 404);
    return host;
  }
}
