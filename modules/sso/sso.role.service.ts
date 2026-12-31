import 'server-only';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import type { AuditAction } from '@/modules/audit_log/audit_log.types';
import { UserSession } from '@/modules/user_session/entities/UserSession';
import { SsoRole } from './entities/SsoRole';
import SsoMessages from './sso.messages';
import { SafeSsoRoleSchema, SsoRoleNameSchema, type SafeSsoRole } from './sso.types';

const MAX_ROLES = 100;
type Actor = { userId: string; userSessionId: string };

/** Which roles of the other site may use the panel. One accepted role is enough; the others a person has do not matter. */
export default class SsoRoleService {
  static async list(): Promise<SafeSsoRole[]> {
    return SafeSsoRoleSchema.array().parse(await (await systemRepository(SsoRole)).find({ order: { isAccepted: 'DESC', name: 'ASC' } }));
  }

  /** At every sign-in. Names never seen before are written down, so that the owner can accept them without typing. */
  static async note(names: string[]): Promise<void> {
    const known = names.filter((name) => SsoRoleNameSchema.safeParse(name).success);
    if (known.length === 0) return;
    const repository = await systemRepository(SsoRole);
    const missing = MAX_ROLES - (await repository.count());
    await repository.update(known, { lastSeenAt: new Date() });
    if (missing > 0) await repository.createQueryBuilder().insert().values(known.slice(0, missing).map((name) => ({ name, lastSeenAt: new Date() }))).orIgnore().execute();
  }

  /** Inside a transaction that then makes a session: until it ends, nobody can refuse a role and miss that session. */
  static async mayEnter(manager: EntityManager, names: string[]): Promise<boolean> {
    const accepted = await manager.find(SsoRole, { where: { isAccepted: true }, order: { name: 'ASC' }, lock: { mode: 'pessimistic_read' } });
    return accepted.some(({ name }) => names.includes(name));
  }

  /** Also adds a name that nobody has come with yet. */
  static async accept(name: string, { userId }: Actor): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.upsert(SsoRole, { name, isAccepted: true }, ['name']);
      await this.record(manager, userId, 'SSO_ROLE_ACCEPTED', name);
    });
  }

  /** Whoever got in only by this role is signed out at once. Nobody can lock out themselves, or everyone. */
  static async refuse(name: string, { userId, userSessionId }: Actor): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const accepted = await manager.find(SsoRole, { where: { isAccepted: true }, order: { name: 'ASC' }, lock: { mode: 'pessimistic_write' } });
      if (!accepted.some((role) => role.name === name)) return;
      const left = accepted.map((role) => role.name).filter((other) => other !== name);
      if (left.length === 0) throw new AppError(SsoMessages.LAST_ROLE, 409);
      const own = await manager.findOneByOrFail(UserSession, { userSessionId });
      if (own.ssoSessionId && !own.ssoRoles?.some((role) => left.includes(role))) throw new AppError(SsoMessages.OWN_ROLE, 409);
      await manager.update(SsoRole, { name }, { isAccepted: false });
      await manager.query(`UPDATE "user_session" SET "sessionStatus" = 'REVOKED' WHERE "sessionStatus" = 'ACTIVE' AND "ssoSessionId" IS NOT NULL AND NOT (COALESCE("ssoRoles", '{}') && $1::varchar[])`, [left]);
      await this.record(manager, userId, 'SSO_ROLE_REFUSED', name);
    });
  }

  /** Only tidies up the list: an accepted one has to be refused first, and one that comes again is listed again. */
  static async remove(name: string, { userId }: Actor): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const { affected } = await manager.delete(SsoRole, { name, isAccepted: false });
      if (!affected) throw new AppError(SsoMessages.STILL_ACCEPTED, 409);
      await this.record(manager, userId, 'SSO_ROLE_REMOVED', name);
    });
  }

  private static record(manager: EntityManager, userId: string, action: AuditAction, target: string): Promise<void> {
    return AuditLogService.record({ userId, action, target }, manager);
  }
}
