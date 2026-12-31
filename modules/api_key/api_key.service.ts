import 'server-only';
import { randomUUID } from 'node:crypto';
import { In } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import AuthMessages from '@/modules/auth/auth.messages';
import { KEYS_FOR_DAYS, ONLY_LOOKS, TARGET, refusalFor, type ApiKeyInput, type ApiKeyRow } from './api_key.types';
import { SsoRole } from '@/modules/sso/entities/SsoRole';
import type { User } from '@/modules/user/entities/User';
import { Watch } from '@/modules/watch/entities/Watch';
import { ApiKey } from './entities/ApiKey';

const MESSAGES = {
  NOT_FOUND: 'This key no longer exists.', EXISTS: 'Another key has this name already.',
  NOT_FOR_KEYS: 'A key does not open this part. Sign in to the panel.', ONLY_READS: 'This key can only read.',
} as const;
/** The beginning lets programs that look for lost secrets find one. */
const PREFIX = 'kw_';
const NOTE_EVERY_MS = 60_000;
/** The other site tells nobody when it takes a role away, so its answer counts for this long. */
const KEYS_FOR_MS = KEYS_FOR_DAYS * 24 * 60 * 60_000;

export default class ApiKeyService {
  static async list(): Promise<ApiKeyRow[]> {
    const rows = await (await systemRepository(ApiKey)).find({ relations: { user: true }, order: { createdAt: 'ASC' } });
    return rows.map(({ apiKeyId, name, scope, user, lastUsedAt, createdAt }) => ({ apiKeyId, name, scope, createdBy: user.name, lastUsedAt: lastUsedAt?.toISOString() ?? null, createdAt: createdAt.toISOString() }));
  }

  /** The key is given back once and never again. */
  static async add({ name, scope }: ApiKeyInput, userId: string): Promise<{ apiKeyId: string; key: string }> {
    const [apiKeyId, key] = [randomUUID(), PREFIX + randomToken()];
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(ApiKey, { apiKeyId, userId, name, scope, keyHash: hashToken(key) });
      await AuditLogService.record({ userId, action: 'API_KEY_ADDED', target: name, detail: scope === 'READ' ? 'Can only read' : 'Can read and change' }, manager);
    }).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(MESSAGES.EXISTS, 409) : error; });
    return { apiKeyId, key };
  }

  /** What an agent told of its server is for persons, and its watches do not come back by themselves. */
  private static async refuseServers(method: string, path: string): Promise<void> {
    const [, kind, id] = TARGET.exec(path) ?? [];
    if (!id || (kind === 'sites' && method !== 'DELETE')) return;
    if (await (await systemRepository(Watch)).existsBy({ watchKind: 'HOST', ...(kind === 'sites' ? { siteId: id } : { watchId: id }) })) throw new AppError(MESSAGES.NOT_FOR_KEYS, 403);
  }

  private static async mayStill({ ssoIssuer, ssoRoles, ssoSeenAt }: User, now: Date): Promise<boolean> {
    if (!ssoIssuer) return true;
    if (!ssoRoles || !ssoSeenAt || now.getTime() - ssoSeenAt.getTime() > KEYS_FOR_MS) return false;
    return (await systemRepository(SsoRole)).existsBy({ isAccepted: true, name: In(ssoRoles) });
  }

  static async remove(apiKeyId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const row = await manager.findOneBy(ApiKey, { apiKeyId });
      if (!row) throw new AppError(MESSAGES.NOT_FOUND, 404);
      await manager.delete(ApiKey, { apiKeyId });
      await AuditLogService.record({ userId, action: 'API_KEY_REMOVED', target: row.name }, manager);
    });
  }

  /** Who made the key must still be allowed in: an administrator here and, for an account of the other site, with an accepted role at a sign-in not long ago. */
  static async authenticate(header: string, method: string, path: string, now = new Date()): Promise<ApiKey> {
    const key = /^Bearer (kw_[\w-]{43})$/.exec(header)?.[1];
    const keys = await systemRepository(ApiKey);
    const row = key ? await keys.findOne({ where: { keyHash: hashToken(key) }, relations: { user: true } }) : null;
    if (!row || row.user.userStatus !== 'ACTIVE' || row.user.userRole !== 'ADMIN' || !await this.mayStill(row.user, now)) throw new AppError(AuthMessages.UNAUTHORIZED, 401);
    const refusal = refusalFor(row.scope, method, path);
    if (refusal) throw new AppError(MESSAGES[refusal], 403);
    await this.refuseServers(method, path);
    if (!['GET', 'HEAD'].includes(method) && !ONLY_LOOKS.test(path)) await AuditLogService.record({ userId: row.userId, action: 'API_KEY_USED', target: row.name, detail: `${method} ${path}`.slice(0, 500) });
    if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > NOTE_EVERY_MS) await keys.update({ apiKeyId: row.apiKeyId }, { lastUsedAt: now });
    return row;
  }
}
