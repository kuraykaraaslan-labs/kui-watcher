import 'server-only';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import AuthMessages from '@/modules/auth/auth.messages';
import { refusalFor, type ApiKeyInput, type ApiKeyRow } from './api_key.types';
import { ApiKey } from './entities/ApiKey';

const MESSAGES = {
  NOT_FOUND: 'This key no longer exists.', EXISTS: 'Another key has this name already.',
  NOT_FOR_KEYS: 'A key does not open this part. Sign in to the panel.', ONLY_READS: 'This key can only read.',
} as const;
/** The beginning lets programs that look for lost secrets find one. */
const PREFIX = 'kw_';
const NOTE_EVERY_MS = 60_000;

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

  static async remove(apiKeyId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const row = await manager.findOneBy(ApiKey, { apiKeyId });
      if (!row) throw new AppError(MESSAGES.NOT_FOUND, 404);
      await manager.delete(ApiKey, { apiKeyId });
      await AuditLogService.record({ userId, action: 'API_KEY_REMOVED', target: row.name }, manager);
    });
  }

  /** Who made the key must still be an administrator. */
  static async authenticate(header: string, method: string, path: string, now = new Date()): Promise<ApiKey> {
    const key = /^Bearer (kw_[\w-]{43})$/.exec(header)?.[1];
    const keys = await systemRepository(ApiKey);
    const row = key ? await keys.findOne({ where: { keyHash: hashToken(key) }, relations: { user: true } }) : null;
    if (!row || row.user.userStatus !== 'ACTIVE' || row.user.userRole !== 'ADMIN') throw new AppError(AuthMessages.UNAUTHORIZED, 401);
    const refusal = refusalFor(row.scope, method, path);
    if (refusal) throw new AppError(MESSAGES[refusal], 403);
    if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > NOTE_EVERY_MS) await keys.update({ apiKeyId: row.apiKeyId }, { lastUsedAt: now });
    return row;
  }
}
