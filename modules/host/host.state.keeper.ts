import 'server-only';
import type { EntityManager } from 'typeorm';
import IncidentService from '@/modules/incident/incident.service';
import type { Watch } from '@/modules/watch/entities/Watch';
import { AgreedState } from './entities/AgreedState';
import type { Host } from './entities/Host';
import { HostState } from './entities/HostState';
import type { HostLook } from './host.keeper';
import HostMessages from './host.messages';
import { differenceOf, idsOf, wordsFor } from './host.state';
import { STATES } from './host.topics';
import type { Lines } from './host.types';

/** What is gone may only be starting again: an update of a program, or the first minutes after a restart. */
const GONE_MS = 2 * 60_000;
const AFTER_START_MS = 5 * 60_000;
/** The agent tells it every minute, and we try the ports every hour. */
const OLD_MS = 10 * 60_000;
const OLD_TRIED_MS = 3 * 3_600_000;
const list = (items: string[]): string => items.slice(0, 5).join('; ') + (items.length > 5 ? `; and ${items.length - 5} more` : '');

export const newestAgreed = (manager: EntityManager, hostId: string, topic: string): Promise<AgreedState | null> => manager.findOne(AgreedState, { where: { hostId, topic }, order: { agreedAt: 'DESC' } });

/** Notes how it is now. The first time that is taken as agreed, until the owner has looked at it. */
export async function keepState(manager: EntityManager, hostId: string, topic: string, { hash, lines }: { hash: string; lines?: Lines }, at: Date): Promise<void> {
  const known = await manager.findOneBy(HostState, { hostId, topic });
  if (known?.seenAt && known.hash === hash) { await manager.update(HostState, { hostId, topic }, { seenAt: at }); return; }
  // Its lines were in a report that did not arrive here; they come again within the hour.
  if (!lines) return;
  await manager.upsert(HostState, { hostId, topic, hash, lines, seenAt: at, changedAt: at }, ['hostId', 'topic']);
  if (!known?.seenAt || !await newestAgreed(manager, hostId, topic)) await manager.insert(AgreedState, { hostId, topic, lines, agreedAt: at, agreedBy: null });
}

/** Compares what is with what was agreed to. */
export async function digestState(manager: EntityManager, watch: Watch, { hostId, upSince }: Host, isSilent: boolean, now: Date, nextAt: Date): Promise<HostLook> {
  const { topic, ignored } = watch.health!;
  const base = { ms: null, shown: [], isSure: true, nextAt };
  const { isTried } = STATES[topic]!;
  const [state, agreed] = [await manager.findOneBy(HostState, { hostId, topic }), await newestAgreed(manager, hostId, topic)];
  if (!state?.seenAt || !agreed || now.getTime() - state.seenAt.getTime() > (isTried ? OLD_TRIED_MS : OLD_MS)) {
    return { ...base, verdict: null, unknown: { reason: 'NO_REPORT', detail: topic === 'OUTSIDE' ? Object.values(state?.scan?.problems ?? {})[0] ?? HostMessages.NOT_TRIED : topic === 'CLOUD' ? HostMessages.NOT_ASKED : HostMessages.NOT_READ } };
  }
  const difference = differenceOf(agreed.lines, state.lines, ignored);
  const isTold = watch.watchState === 'SLOW' || watch.watchState === 'DOWN';
  const isStarting = !isTried && (now.getTime() - state.changedAt!.getTime() < GONE_MS || (upSince !== null && now.getTime() - upSince.getTime() < AFTER_START_MS));
  // A server that is off has no open ports; that is told already.
  if (topic === 'OUTSIDE' && isSilent) difference.removed = {};
  let { bads, warnings } = wordsFor(topic, difference);
  if (isStarting && !isTold && !wordsFor(topic, difference).isUrgent) ({ bads, warnings } = wordsFor(topic, { ...difference, removed: {} }));
  const detail = list([...bads, ...warnings]).slice(0, 1_000);
  const ids = bads.length > 0 ? idsOf(difference) : [];
  const isMore = watch.watchState === 'DOWN' && ids.some((id) => !state.told.includes(id));
  const apply = async (inside: EntityManager): Promise<void> => {
    if (ids.join('\n') !== state.told.join('\n')) await inside.update(HostState, { hostId, topic }, { told: ids });
    // The incident is open for something else, and this must not hide behind it.
    if (isMore) await IncidentService.gotSlow(inside, watch, detail, now);
  };
  return { ...base, verdict: bads.length > 0 ? { result: 'FAILED', reason: 'NOT_AGREED', detail } : warnings.length > 0 ? { result: 'SLOW', reason: 'NOT_AGREED', detail } : { result: 'OK', reason: null, detail: null }, apply };
}
