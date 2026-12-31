import 'server-only';
import type { EntityManager } from 'typeorm';
import { systemRepository } from '@/libs/typeorm';
import type { ListAuditLogsInput } from './audit_log.dto';
import { SafeAuditLogSchema, type AuditAction, type SafeAuditLog } from './audit_log.types';
import { AuditLog } from './entities/AuditLog';

export type AuditEntry = { userId?: string | null; action: AuditAction; target: string; detail?: string };

export default class AuditLogService {
  /** Pass the manager of a transaction to keep the record and the change together. */
  static async record({ userId = null, action, target, detail }: AuditEntry, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.getRepository(AuditLog) : await systemRepository(AuditLog);
    await repository.insert({ userId, action, target, detail: detail ?? null });
  }

  static async list({ page, limit }: ListAuditLogsInput): Promise<{ items: SafeAuditLog[]; total: number }> {
    const [rows, total] = await (await systemRepository(AuditLog)).findAndCount({
      order: { createdAt: 'DESC', auditLogId: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items: SafeAuditLogSchema.array().parse(rows), total };
  }
}
