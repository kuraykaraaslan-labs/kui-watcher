import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { Maintenance } from './entities/Maintenance';
import type { MaintenanceInput } from './maintenance.dto';
import { concerns, windowUntil } from './maintenance.window';

const NOT_FOUND = 'This maintenance no longer exists.';

export default class MaintenanceService {
  /** `until`: the end, if it is going on now. */
  static async list(now = new Date()): Promise<(Omit<Maintenance, 'createdAt'> & { until: Date | null })[]> {
    const rows = await (await systemRepository(Maintenance)).find({ order: { createdAt: 'DESC' } });
    return rows.map(({ maintenanceId, name, tags, startsAt, endsAt, schedule, timeZone, minutes }) => ({ maintenanceId, name, tags, startsAt, endsAt, schedule, timeZone, minutes, until: windowUntil({ startsAt, endsAt, schedule, timeZone, minutes }, now) }));
  }

  /** When the last maintenance that concerns a site with these tags now is over. */
  static async until(manager: EntityManager, tags: string[], now: Date): Promise<Date | null> {
    const ends = (await manager.find(Maintenance)).filter((row) => concerns(row.tags, tags)).flatMap((row) => windowUntil(row, now) ?? []);
    return ends.length > 0 ? new Date(Math.max(...ends.map((end) => end.getTime()))) : null;
  }

  static async add(input: MaintenanceInput, userId: string): Promise<string> {
    const maintenanceId = randomUUID();
    const { name, tags, repeats, startsAt, endsAt, schedule, timeZone, minutes } = input;
    const when = repeats ? { startsAt: null, endsAt: null, schedule, timeZone, minutes } : { startsAt: new Date(startsAt!), endsAt: new Date(endsAt!), schedule: null, timeZone: null, minutes: null };
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(Maintenance, { maintenanceId, name, tags, ...when });
      await AuditLogService.record({ userId, action: 'MAINTENANCE_ADDED', target: name, detail: repeats ? `${schedule} (${timeZone}), ${minutes} minutes` : `${startsAt} to ${endsAt}` }, manager);
    });
    return maintenanceId;
  }

  static async remove(maintenanceId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const row = await manager.findOneBy(Maintenance, { maintenanceId });
      if (!row) throw new AppError(NOT_FOUND, 404);
      await manager.delete(Maintenance, { maintenanceId });
      await AuditLogService.record({ userId, action: 'MAINTENANCE_REMOVED', target: row.name }, manager);
    });
  }
}
