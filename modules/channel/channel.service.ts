import 'server-only';
import { randomUUID } from 'node:crypto';
import { In, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { decryptSecret, encryptSecret, randomToken } from '@/libs/crypto';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { concerns } from '@/modules/maintenance/maintenance.window';
import { Watch } from '@/modules/watch/entities/Watch';
import type { ChannelInput } from './channel.dto';
import ChannelMessages from './channel.messages';
import { quietUntil } from './channel.quiet';
import { takes } from './channel.orders';
import { sendTo, telegramChats } from './channel.send';
import { CHANNEL_NEEDS, ChannelTargetSchema, SafeChannelSchema, type ChannelTarget, type Message, type SafeChannel, type TelegramChat } from './channel.types';
import { Channel } from './entities/Channel';
import { Delivery } from './entities/Delivery';

const contextOf = (channelId: string): string => `channel:${channelId}:target`;
export const targetOf = ({ channelId, target }: Pick<Channel, 'channelId' | 'target'>): ChannelTarget => ChannelTargetSchema.parse(JSON.parse(decryptSecret(target, contextOf(channelId))));
const shownOf = ({ to, url }: ChannelTarget): string => (url ? new URL(url).host : to.join(', '));
const targetFrom = ({ to, url, account, from, template, language, say }: ChannelInput, secret: string): ChannelTarget => ({ to, url, secret, account, from, template, language, say });

export default class ChannelService {
  static async list(): Promise<{ items: SafeChannel[]; hasMailServer: boolean }> {
    const rows = await (await systemRepository(Channel)).find({ order: { position: 'ASC', name: 'ASC' } });
    return { items: SafeChannelSchema.array().parse(rows.map((row) => ({ ...row, settings: targetOf(row) }))), hasMailServer: Boolean(serverEnv().SMTP_URL) };
  }

  /** The secret signs the calls of a webhook. It is shown this once. */
  static async add(input: ChannelInput, userId: string): Promise<{ channelId: string; secret: string | null }> {
    const channelId = randomUUID();
    const target: ChannelTarget = targetFrom(input, input.channelKind === 'WEBHOOK' ? randomToken() : input.secret);
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(Channel, { channelId, ...this.columns(channelId, input, target) });
      await AuditLogService.record({ userId, action: 'CHANNEL_ADDED', target: input.name, detail: shownOf(target) }, manager);
    });
    return { channelId, secret: input.channelKind === 'WEBHOOK' ? target.secret : null };
  }

  /** With another address a webhook gets another secret, so that who answered at the old one cannot sign for the new one. Shown this once. */
  static async change(channelId: string, input: ChannelInput, userId: string): Promise<{ secret: string | null }> {
    return (await systemDataSource()).transaction(async (manager) => {
      const channel = await this.find(manager, channelId);
      if (channel.channelKind !== input.channelKind) throw new AppError(ChannelMessages.KIND_FIXED, 409);
      const stored = targetOf(channel);
      const fresh = input.channelKind === 'WEBHOOK' && input.url && input.url !== stored.url ? randomToken() : null;
      const target = targetFrom({ ...input, url: input.url || stored.url }, input.channelKind === 'WEBHOOK' ? fresh ?? stored.secret : input.secret || stored.secret);
      await manager.update(Channel, { channelId }, this.columns(channelId, input, target));
      await AuditLogService.record({ userId, action: 'CHANNEL_CHANGED', target: input.name, detail: input.isActive ? shownOf(target) : 'Switched off' }, manager);
      return { secret: fresh };
    });
  }

  static async remove(channelId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const { name } = await this.find(manager, channelId);
      await manager.delete(Channel, { channelId });
      await manager.query('UPDATE "watch" SET "channelIds" = array_remove("channelIds", $1::uuid) WHERE $1::uuid = ANY("channelIds")', [channelId]);
      await AuditLogService.record({ userId, action: 'CHANNEL_REMOVED', target: name }, manager);
    });
  }

  /** At once and without the worker, so that the answer says whether it works. */
  static async test(channelId: string): Promise<void> {
    const channel = await this.find((await systemDataSource()).manager, channelId);
    const text = 'This is a test. Messages about your sites arrive this way.\n';
    try {
      await sendTo(channel.channelKind, targetOf(channel), { id: randomUUID(), kind: 'TEST', subject: 'kui-watcher: test', text, data: {} });
    } catch (error) {
      await this.noteFailure(channelId, (error as Error).message);
      throw new AppError(ChannelMessages.notSent((error as Error).message.slice(0, 300)), 502);
    }
    await this.noteSuccess(channelId);
  }

  static async telegramChats(secret: string, channelId: string | null): Promise<TelegramChat[]> {
    const channel = !secret && channelId ? await this.find((await systemDataSource()).manager, channelId) : null;
    const token = secret || (channel?.channelKind === 'TELEGRAM' ? targetOf(channel).secret : '');
    if (!/^\d+:[\w-]+$/.test(token)) throw new AppError(ChannelMessages.TOKEN_MISSING, 400);
    return telegramChats(token).catch((error: Error) => { throw new AppError(error.message.slice(0, 300), 502); });
  }

  /** Those that the watches name, and for the others those whose tags fit. */
  static async forWatches(manager: EntityManager, watchIds: string[]): Promise<{ channel: Channel; watchIds: string[] }[]> {
    const watches = await manager.find(Watch, { where: { watchId: In(watchIds) }, relations: { site: true } });
    const channels = await manager.find(Channel, { where: { isActive: true }, order: { position: 'ASC' } });
    const takenBy = ({ channelId, tags }: Channel) => watches.filter(({ channelIds, site }) => (channelIds ? channelIds.includes(channelId) : concerns(tags, site.tags))).map(({ watchId }) => watchId);
    return channels.map((channel) => ({ channel, watchIds: takenBy(channel) })).filter((entry) => entry.watchIds.length > 0);
  }

  /** Writes a message down for each channel; the worker sends it. Quiet hours hold back everything but "down". */
  static async queue(manager: EntityManager, channels: Channel[], message: Message, incidentId: string | null, now: Date, messageId: string = randomUUID(), isFallback = false): Promise<void> {
    const takers = channels.filter(({ channelKind }) => takes(channelKind, message.kind));
    if (takers.length === 0) return;
    await manager.insert(Delivery, takers.map((channel) => ({
      messageId, channelId: channel.channelId, incidentId, deliveryKind: message.kind, subject: message.subject.slice(0, 300), text: message.text, data: message.data, isFallback,
      nextAttemptAt: (message.kind === 'DOWN' ? null : quietUntil(channel, now)) ?? now, createdAt: now,
    })) as never);
  }

  static async noteSuccess(channelId: string): Promise<void> {
    await (await systemRepository(Channel)).update({ channelId }, { lastSentAt: new Date(), lastError: null, lastErrorAt: null });
  }

  static async noteFailure(channelId: string, error: string): Promise<void> {
    await (await systemRepository(Channel)).update({ channelId }, { lastError: error.slice(0, 500), lastErrorAt: new Date() });
  }

  private static columns(channelId: string, { name, channelKind, isActive, isSlowed, isMonthly, position, tags, remindMinutes, quietFrom, quietTo, timeZone }: ChannelInput, target: ChannelTarget) {
    if (CHANNEL_NEEDS[channelKind].some((field) => target[field].length === 0)) throw new AppError(ChannelMessages.TARGET_MISSING, 400);
    return { name, channelKind, isActive, isSlowed, isMonthly, position, tags, remindMinutes, quietFrom, quietTo, timeZone, shown: shownOf(target), target: encryptSecret(JSON.stringify(target), contextOf(channelId)) };
  }

  private static async find(manager: EntityManager, channelId: string): Promise<Channel> {
    const channel = await manager.findOneBy(Channel, { channelId });
    if (!channel) throw new AppError(ChannelMessages.NOT_FOUND, 404);
    return channel;
  }
}
