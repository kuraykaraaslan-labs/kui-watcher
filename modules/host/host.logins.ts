import 'server-only';
import type { EntityManager } from 'typeorm';
import { Event } from '@/modules/event/entities/Event';
import EventService from '@/modules/event/event.service';
import { HostState } from './entities/HostState';
import { hashOf } from './host.outside';
import { keepState } from './host.state.keeper';
import { linesOfLogin, textOfLogin } from './host.state';
import type { Lines, LoginEvent } from './host.types';

/** So many names of accounts, keys and networks are kept for one server. After that a new one still shows, but without its name. */
const MOST_NAMES = 2_900;
const MORE = 'More names than are kept';
/** Of a year. */
const MOST_EVENTS = 50_000;

/** Every login is an event. What was never seen before in one of them, an account, a key or a network, is a new line of the state LOGINS. */
export async function keepLogins(manager: EntityManager, hostId: string, logins: LoginEvent[], now: Date): Promise<void> {
  const state = await manager.findOneBy(HostState, { hostId, topic: 'LOGINS' });
  const lines: Lines = { ...state?.lines };
  const isFirst = !state?.seenAt;
  const events = [...logins].sort((a, b) => a.at.localeCompare(b.at)).map((login) => {
    const fresh = Object.entries(linesOfLogin(login)).filter(([name]) => !Object.hasOwn(lines, name));
    for (const [name, value] of fresh) lines[Object.keys(lines).length < MOST_NAMES ? name : MORE] = Object.keys(lines).length < MOST_NAMES ? value : `the last one on ${login.at.slice(0, 10)}`;
    return { hostId, eventKey: login.id, at: new Date(login.at), kind: login.kind, text: textOfLogin(login), isNew: !isFirst && fresh.length > 0 };
  });
  if (events.length > 0 && await manager.countBy(Event, { hostId }) < MOST_EVENTS) await EventService.note(manager, events);
  await keepState(manager, hostId, 'LOGINS', { hash: hashOf(lines), lines }, now);
}
