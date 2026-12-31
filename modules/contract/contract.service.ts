import 'server-only';
import type { EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import { dayOf, daysBetween, endingOf, nextEnd } from './contract.dates';
import type { ContractInput, ContractList, ContractRow } from './contract.types';
import { Contract } from './entities/Contract';

const MESSAGES = { NOT_FOUND: 'This contract no longer exists.', EXISTS: 'Another contract has this name already.' } as const;
/** So long one that is over is still worth a word. */
const KNOWN_DAYS = 30;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** What costs money or ends. Entered by hand; nothing is asked of a provider. */
export default class ContractService {
  static async list(now = new Date()): Promise<ContractList> {
    const today = dayOf(now, serverEnv().TIME_ZONE);
    const items = (await (await systemRepository(Contract)).find()).map((row) => this.rowOf(row, today)).sort((a, b) => (a.endsAt ?? '9').localeCompare(b.endsAt ?? '9') || a.name.localeCompare(b.name));
    const sums = new Map<string, number>();
    for (const { price, currency, everyMonths } of items) if (price && everyMonths) sums.set(currency, (sums.get(currency) ?? 0) + (Number(price) * 12) / everyMonths);
    return { items, perYear: [...sums].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 })) };
  }

  /** Those that end or renew within their time of warning, and those that are over. */
  static async due(now = new Date()): Promise<ContractRow[]> {
    return (await this.list(now)).items.filter(({ daysLeft, remindDays }) => daysLeft !== null && daysLeft <= remindDays && daysLeft >= -KNOWN_DAYS);
  }

  static async add(input: ContractInput, userId: string): Promise<string> {
    return this.guarded(async (manager) => {
      const { identifiers } = await manager.insert(Contract, input);
      await AuditLogService.record({ userId, action: 'CONTRACT_ADDED', target: input.name }, manager);
      return identifiers[0]!.contractId as string;
    });
  }

  static async change(contractId: string, input: ContractInput, userId: string): Promise<void> {
    await this.guarded(async (manager) => {
      await this.find(manager, contractId);
      await manager.update(Contract, { contractId }, input);
      await AuditLogService.record({ userId, action: 'CONTRACT_CHANGED', target: input.name }, manager);
    });
  }

  static async remove(contractId: string, userId: string): Promise<void> {
    await this.guarded(async (manager) => {
      const { name } = await this.find(manager, contractId);
      await manager.delete(Contract, { contractId });
      await AuditLogService.record({ userId, action: 'CONTRACT_REMOVED', target: name }, manager);
    });
  }

  /** Reminds once before each end. Several in one round are one message. */
  static async round(now = new Date()): Promise<void> {
    const today = dayOf(now, serverEnv().TIME_ZONE);
    await (await systemDataSource()).transaction(async (manager) => {
      const rows = await manager.find(Contract, { lock: { mode: 'pessimistic_write' } });
      const due = rows.map((row) => this.rowOf(row, today)).filter(({ contractId, endsAt, daysLeft, remindDays }) => daysLeft !== null && daysLeft <= remindDays && rows.find((row) => row.contractId === contractId)!.remindedFor !== endsAt);
      if (due.length === 0) return;
      for (const { contractId, endsAt } of due) await manager.update(Contract, { contractId }, { remindedFor: endsAt });
      // It belongs to no site, so it goes to those who are told about all of them.
      const channels = (await manager.find(Channel, { where: { isActive: true }, order: { position: 'ASC' } })).filter(({ tags }) => tags.length === 0);
      await ChannelService.queue(manager, channels, this.message(due), null, now);
    });
  }

  private static message(due: ContractRow[]): Message {
    const link = `${serverEnv().PANEL_URL.replace(/\/$/, '')}/contracts`;
    const lines = due.map((row) => `- ${oneLine(row.name)}${row.provider && ` at ${oneLine(row.provider)}`} ${endingOf(row)}, on ${row.endsAt}${row.price ? `: ${row.currency} ${row.price}` : ''}`);
    return {
      kind: 'ENDING', subject: due.length === 1 ? `${oneLine(due[0]!.name)} ${endingOf(due[0]!)}` : `${due.length} contracts end or renew soon`,
      text: `${lines.join('\n')}\n\nContracts: ${link}\n`, data: { contracts: due.map(({ name, provider, endsAt, isRenewed, price, currency }) => ({ name, provider, endsAt, isRenewed, price, currency })) },
    };
  }

  private static rowOf({ contractId, name, provider, price, currency, everyMonths, endsAt, isRenewed, remindDays, note }: Contract, today: string): ContractRow {
    const end = endsAt && isRenewed && everyMonths ? nextEnd(endsAt, everyMonths, today) : endsAt;
    return { contractId, name, provider, price, currency, everyMonths, endsAt: end, isRenewed, remindDays, note, daysLeft: end ? daysBetween(today, end) : null };
  }

  private static async find(manager: EntityManager, contractId: string): Promise<Contract> {
    const contract = await manager.findOneBy(Contract, { contractId });
    if (!contract) throw new AppError(MESSAGES.NOT_FOUND, 404);
    return contract;
  }

  private static async guarded<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return (await systemDataSource()).transaction(work).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(MESSAGES.EXISTS, 409) : error; });
  }
}
