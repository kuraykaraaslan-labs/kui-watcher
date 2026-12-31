import 'server-only';
import { LessThan, type EntityManager } from 'typeorm';
import { systemRepository } from '@/libs/typeorm';
import { Event } from './entities/Event';
import type { EventRow } from './event.types';

const KEEP_DAYS = 365;
const DAY_MS = 86_400_000;

export default class EventService {
  static async note(manager: EntityManager, events: Pick<Event, 'hostId' | 'eventKey' | 'at' | 'kind' | 'text' | 'isNew'>[]): Promise<void> {
    if (events.length > 0) await manager.createQueryBuilder().insert().into(Event).values(events).orIgnore().execute();
  }

  static async list(hostId: string, take = 30): Promise<EventRow[]> {
    const rows = await (await systemRepository(Event)).find({ where: { hostId }, order: { at: 'DESC', eventKey: 'ASC' }, take });
    return rows.map(({ eventId, at, kind, text, isNew }) => ({ eventId, at: at.toISOString(), kind, text, isNew }));
  }

  static async tidy(now = new Date()): Promise<void> {
    await (await systemRepository(Event)).delete({ at: LessThan(new Date(now.getTime() - KEEP_DAYS * DAY_MS)) });
  }
}
