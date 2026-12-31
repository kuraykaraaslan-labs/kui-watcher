import 'server-only';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import { systemDataSource } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { Host } from '@/modules/host/entities/Host';
import IncidentService from '@/modules/incident/incident.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import { Site } from './entities/Site';
import type { AddSitesInput, SiteDetails, SiteInput } from './site.dto';
import SiteMessages from './site.messages';

/** Without a name of its own, the address as people say it: "example.com" or "example.com/shop". */
function nameOf(address: string): string {
  const { host, pathname, search } = new URL(address);
  return `${host}${pathname === '/' && !search ? '' : pathname}${search}`.slice(0, 200);
}

export default class SiteService {
  /** Each address becomes a site with one watch. An address or a name that is there already is left alone. */
  static async addMany({ addresses, tags, ...rhythm }: AddSitesInput, userId: string): Promise<{ added: number; skipped: string[] }> {
    return (await systemDataSource()).transaction(async (manager) => {
      const skipped: string[] = [];
      for (const { url, name: given } of addresses) {
        const name = given ?? nameOf(url);
        if (await manager.existsBy(Watch, { url })) {
          skipped.push(name);
          continue;
        }
        const { raw } = await manager.createQueryBuilder().insert().into(Site).values({ name, tags }).orIgnore().returning('"siteId"').execute();
        const [row] = raw as { siteId: string }[];
        if (!row) {
          skipped.push(name);
          continue;
        }
        await WatchService.insert(manager, row.siteId, WatchSettingsDTO.parse({ ...rhythm, name: 'Is it up?', url }));
        await AuditLogService.record({ userId, action: 'SITE_ADDED', target: name.split('?')[0]! }, manager);
      }
      return { added: addresses.length - skipped.length, skipped };
    });
  }

  static async get(siteId: string): Promise<SiteDetails> {
    return (await systemDataSource()).transaction((manager) => this.find(manager, siteId));
  }

  static async change(siteId: string, { name, tags, hostId, steps, notes }: SiteInput, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      await this.find(manager, siteId);
      if (hostId && !await manager.existsBy(Host, { hostId })) throw new AppError(SiteMessages.NO_HOST, 409);
      await manager.update(Site, { siteId }, { name, tags, hostId, steps, notes });
      await AuditLogService.record({ userId, action: 'SITE_CHANGED', target: name }, manager);
    }).catch((error: unknown) => {
      throw isUniqueViolation(error) ? new AppError(SiteMessages.NAME_TAKEN, 409) : error;
    });
  }

  /** With all its watches and their history. */
  static async remove(siteId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const { name } = await this.find(manager, siteId);
      for (const { watchId } of await manager.findBy(Watch, { siteId })) await IncidentService.letGo(manager, watchId, new Date());
      await manager.delete(Site, { siteId });
      await AuditLogService.record({ userId, action: 'SITE_REMOVED', target: name }, manager);
    });
  }

  private static async find(manager: EntityManager, siteId: string): Promise<SiteDetails> {
    const site = await manager.findOneBy(Site, { siteId });
    if (!site) throw new AppError(SiteMessages.NOT_FOUND, 404);
    const { name, tags, hostId, steps, notes } = site;
    return { siteId, name, tags, hostId, steps, notes };
  }
}
