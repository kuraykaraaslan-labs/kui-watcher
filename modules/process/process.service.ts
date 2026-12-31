import 'server-only';
import { systemRepository } from '@/libs/typeorm';
import { ProcessHeartbeat } from './entities/ProcessHeartbeat';
import type { ProcessName } from './process.types';

export const BEAT_EVERY_MS = 15_000;
/** Two beats may be missed before a process counts as down, so that is known within a minute. */
const ALIVE_SECONDS = 40;

/** By the clock of the database, so that the processes need not agree about the time. */
export default class ProcessService {
  static async beat(name: ProcessName): Promise<void> {
    await (await systemRepository(ProcessHeartbeat)).query(
      'INSERT INTO "process_heartbeat" ("name", "seenAt") VALUES ($1, now()) ON CONFLICT ("name") DO UPDATE SET "seenAt" = now()', [name]);
  }

  /** At an orderly end: it is down now, not only after a while. */
  static async leave(name: ProcessName): Promise<void> {
    await (await systemRepository(ProcessHeartbeat)).delete({ name });
  }

  static async alive(): Promise<ProcessName[]> {
    const rows: { name: ProcessName }[] = await (await systemRepository(ProcessHeartbeat)).query(
      `SELECT "name" FROM "process_heartbeat" WHERE "seenAt" > now() - make_interval(secs => $1)`, [ALIVE_SECONDS]);
    return rows.map(({ name }) => name);
  }
}
