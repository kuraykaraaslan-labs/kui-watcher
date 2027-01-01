import 'server-only';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import type { ListChecksInput } from '@/modules/watch/watch.dto';
import { SafeCheckSchema, type SafeCheck } from './check.types';
import { Check } from './entities/Check';

const KEEP_DAYS = 14;
/** Made early, so that a check at midnight finds its day also if the round before was missed. */
const DAYS_AHEAD = 3;
const DAY_MS = 86_400_000;
const nameOf = (day: string): string => `check_${day.replaceAll('-', '')}`;

export default class CheckService {
  static async list(watchId: string, { page, limit }: ListChecksInput): Promise<{ items: SafeCheck[]; total: number }> {
    const [rows, total] = await (await systemRepository(Check)).findAndCount({ where: { watchId }, order: { startedAt: 'DESC', checkId: 'DESC' }, skip: (page - 1) * limit, take: limit });
    return { items: SafeCheckSchema.array().parse(rows), total };
  }

  /** One partition per day (UTC). Those that are too old are dropped, which is quicker than deleting two million rows. */
  static async keepDays(now = new Date()): Promise<void> {
    const source = await systemDataSource();
    // Yesterday too: a new database may get, just after midnight, a check that began before it.
    for (let ahead = -1; ahead <= DAYS_AHEAD; ahead++) {
      const [from, to] = [ahead, ahead + 1].map((days) => new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10)) as [string, string];
      // Names and dates are made here from a date, so there is nothing foreign in this text.
      await source.query(`CREATE TABLE IF NOT EXISTS "${nameOf(from)}" PARTITION OF "check" FOR VALUES FROM ('${from} 00:00:00+00') TO ('${to} 00:00:00+00')`);
    }
    const oldest = nameOf(new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10));
    const parts: { name: string }[] = await source.query(`SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid WHERE i.inhparent = '"check"'::regclass`);
    for (const { name } of parts) if (/^check_\d{8}$/.test(name) && name < oldest) await source.query(`DROP TABLE "${name}"`);
  }
}
