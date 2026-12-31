import 'server-only';
import type { EntityManager } from 'typeorm';
import EventService from '@/modules/event/event.service';
import { HostState } from './entities/HostState';
import { hashOf } from './host.outside';
import { keepState } from './host.state.keeper';
import { linesOfLogin, textOfLogin } from './host.state';
import type { Lines, LoginEvent } from './host.types';

/** Every login is an event. What was never seen before in one of them, an account, a key or a network, is a new line of the state LOGINS. */
export async function keepLogins(manager: EntityManager, hostId: string, logins: LoginEvent[], now: Date): Promise<void> {
  const state = await manager.findOneBy(HostState, { hostId, topic: 'LOGINS' });
  const lines: Lines = { ...state?.lines };
  const isFirst = !state?.seenAt;
  const events = [...logins].sort((a, b) => a.at.localeCompare(b.at)).map((login) => {
    const fresh = Object.entries(linesOfLogin(login)).filter(([name]) => !Object.hasOwn(lines, name));
    for (const [name, value] of fresh) lines[name] = value;
    return { hostId, eventKey: login.id, at: new Date(login.at), kind: login.kind, text: textOfLogin(login), isNew: !isFirst && fresh.length > 0 };
  });
  await EventService.note(manager, events);
  await keepState(manager, hostId, 'LOGINS', { hash: hashOf(lines), lines }, now);
}
