import 'server-only';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { withoutQuery } from '@/libs/hide';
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

/** Without a name of its own, the address as people say it: "example.com" or "example.com/shop". What stands behind "?" may be a key, so there it is a number. */
async function nameOf(manager: EntityManager, address: string): Promise<string> {
  const { host, pathname, search } = new URL(address);
  const name = `${host}${pathname === '/' && !search ? '' : pathname}`.slice(0, 190);
  for (let number = 2; search; number++) if (!await manager.existsBy(Site, { name: `${name} ${number}` })) return `${name} ${number}`;
  return name;
}

export default class SiteService {
  /** Each address becomes a site with one watch. An address or a name that is there already is left alone. */
  static async addMany({ addresses, tags, ...rhythm }: AddSitesInput, userId: string): Promise<{ added: number; skipped: string[] }> {
    return (await systemDataSource()).transaction(async (manager) => {
      const skipped: string[] = [];
      for (const { url, name: given } of addresses) {
        if (await manager.existsBy(Watch, { url })) {
          skipped.push(given ?? withoutQuery(url).replace(/^https?:\/\/|\/$/g, ''));
          continue;
        }
        const name = given ?? await nameOf(manager, url);
        const { raw } = await manager.createQueryBuilder().insert().into(Site).values({ name, tags }).orIgnore().returning('"siteId"').execute();
        const [row] = raw as { siteId: string }[];
        if (!row) {
          skipped.push(name);
          continue;
        }
        await WatchService.insert(manager, row.siteId, WatchSettingsDTO.parse({ ...rhythm, name: 'Is it up?', url }));
        await AuditLogService.record({ userId, action: 'SITE_ADDED', target: name }, manager);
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
