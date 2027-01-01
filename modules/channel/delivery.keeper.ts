import 'server-only';
import { In, LessThanOrEqual, MoreThan, Not } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { takes } from './channel.orders';
import { isSerious, nextAt, sitesIn, together, TOGETHER, WINDOW_MS } from './channel.slowdown';
import { sendTo } from './channel.send';
import ChannelService, { targetOf } from './channel.service';
import { Channel } from './entities/Channel';
import { Delivery } from './entities/Delivery';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';

/** After the 1st, 2nd ... failure. Together about five hours, so that a mail server that is away for a while loses nothing. */
const WAIT_SECONDS = [5, 15, 60, 300, 900, 1_800, 3_600, 3_600, 7_200];
/** Then the next channel takes over: within half a minute, because it may be about something that is down. */
const HAND_OVER_AFTER = 3;
const MAX_AT_ONCE = 10;
const KEEP_DAYS = 90;

/** Sends what is waiting. A message can arrive twice if the worker is killed while it sends, but it is never lost. */
export class DeliveryKeeper {
  private readonly working = new Map<string, Promise<void>>();

  async round(now = new Date()): Promise<void> {
    await this.slowDown(now);
    const due = await (await systemRepository(Delivery)).find({
      where: { deliveryStatus: 'WAITING', nextAttemptAt: LessThanOrEqual(now), deliveryId: Not(In([...this.working.keys()])) }, relations: { channel: true },
      order: { nextAttemptAt: 'ASC' }, take: MAX_AT_ONCE - this.working.size,
    });
    for (const delivery of this.working.size < MAX_AT_ONCE ? due : []) {
      const work = this.send(delivery)
        .catch((error: unknown) => logger.error('The end of a message could not be stored', error))
        .finally(() => this.working.delete(delivery.deliveryId));
      this.working.set(delivery.deliveryId, work);
    }
  }

  async settled(): Promise<void> {
    await Promise.all(this.working.values());
  }

  async tidy(): Promise<void> {
    await (await systemRepository(Delivery)).query(`DELETE FROM "delivery" WHERE "createdAt" < now() - make_interval(days => $1)`, [KEEP_DAYS]);
  }

  /** Holds messages back while a channel has sent many, and then makes one of them. Only this worker sends, so nothing goes out in between. */
  private async slowDown(now: Date): Promise<void> {
    const deliveries = await systemRepository(Delivery);
    // What was tried already goes its own way, and what came from another channel is needed now.
    const due = await deliveries.find({
      where: { deliveryStatus: 'WAITING', nextAttemptAt: LessThanOrEqual(now), attempts: 0, isFallback: false, deliveryId: Not(In([...this.working.keys()])), channel: { isSlowed: true } },
      relations: { channel: true, incident: true }, order: { createdAt: 'ASC' }, take: 500,
    });
    for (const channelId of new Set(due.map((delivery) => delivery.channelId))) {
      let waiting = due.filter((delivery) => delivery.channelId === channelId);
      const sent = await deliveries.find({ where: { channelId, deliveryStatus: 'SENT', sentAt: MoreThan(new Date(now.getTime() - WINDOW_MS)) }, select: { deliveryId: true, sentAt: true, deliveryKind: true, data: true } });
      const known = new Set(sent.filter(({ deliveryKind }) => deliveryKind === 'DOWN').flatMap(sitesIn));
      const isUrgent = waiting.some((delivery) => delivery.deliveryKind === 'DOWN' && sitesIn(delivery).some((site) => !known.has(site)));
      const at = nextAt(sent.flatMap(({ sentAt }) => sentAt ?? []), isUrgent, now);
      if (at > now) {
        // Asked again soon, because something urgent may come and shorten the pause for all.
        await deliveries.update({ deliveryId: In(waiting.map(({ deliveryId }) => deliveryId)) }, { nextAttemptAt: new Date(Math.min(at.getTime(), now.getTime() + 30_000)), wasHeld: true });
        continue;
      }
      if (['TWILIO_CALL', 'NETGSM_CALL'].includes(waiting[0]!.channel.channelKind)) {
        // Nobody should be woken for something that is well again.
        const over = waiting.filter(({ wasHeld, incident }) => wasHeld && incident?.closedAt);
        if (over.length > 0) await deliveries.update({ deliveryId: In(over.map(({ deliveryId }) => deliveryId)) }, { deliveryStatus: 'COLLECTED' });
        waiting = waiting.filter((delivery) => !over.includes(delivery));
      }
      if (waiting.length < 2 || (waiting.length < TOGETHER && !waiting.some(({ wasHeld }) => wasHeld))) continue;
      const { kind, subject, text, data } = together(waiting.map((delivery) => ({ kind: delivery.deliveryKind, subject: delivery.subject, text: delivery.text, data: delivery.data })));
      const last = waiting.at(-1)!;
      await (await systemDataSource()).transaction(async (manager) => {
        await manager.update(Delivery, { deliveryId: In(waiting.filter((delivery) => delivery !== last).map(({ deliveryId }) => deliveryId)) }, { deliveryStatus: 'COLLECTED' });
        await manager.update(Delivery, { deliveryId: last.deliveryId }, { deliveryKind: kind, subject: subject.slice(0, 300), text, data } as never);
      });
    }
  }

  private async send({ deliveryId, messageId, incidentId, channel, deliveryKind: kind, subject, text, data, attempts }: Delivery): Promise<void> {
    const deliveries = await systemRepository(Delivery);
    try {
      if (!channel.isActive) throw new Error('The channel is switched off');
      await sendTo(channel.channelKind, targetOf(channel), { id: messageId, kind, subject, text, data });
    } catch (problem) {
      const error = (problem as Error).message.slice(0, 500);
      logger.warn(`A message could not be sent through ${channel.name}`, error);
      await ChannelService.noteFailure(channel.channelId, error);
      const tried = attempts + 1;
      if (tried >= HAND_OVER_AFTER && await this.handOver(messageId, incidentId, channel, { kind, subject, text, data }, error)) {
        await deliveries.update({ deliveryId }, { deliveryStatus: 'FAILED', attempts: tried, error });
        return;
      }
      const wait = WAIT_SECONDS[tried - 1];
      await deliveries.update({ deliveryId }, { attempts: tried, error, ...(wait ? { nextAttemptAt: new Date(Date.now() + wait * 1000) } : { deliveryStatus: 'FAILED' as const }) });
      return;
    }
    await deliveries.update({ deliveryId }, { deliveryStatus: 'SENT', sentAt: new Date(), attempts: attempts + 1, error: null });
    await ChannelService.noteSuccess(channel.channelId);
  }

  /** To the next channel that does not have this message yet. False: there is none, so this one goes on trying. */
  private async handOver(messageId: string, incidentId: string | null, failed: Channel, message: Parameters<typeof ChannelService.queue>[2], error: string): Promise<boolean> {
    return (await systemDataSource()).transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`message:${messageId}`]);
      const has = (await manager.findBy(Delivery, { messageId })).map(({ channelId }) => channelId);
      const others = (await manager.find(Channel, { where: { isActive: true, channelId: Not(In(has)) }, order: { position: 'ASC', name: 'ASC' } })).filter(({ channelKind }) => takes(channelKind, message.kind));
      // One with tags is for somebody who may not hear of everything. Of what it is not for it only says that there is something, and only if it is serious and nobody else is left.
      const watchIds = incidentId ? (await manager.findBy(IncidentWatch, { incidentId })).flatMap(({ watchId }) => watchId ?? []) : [];
      const meant = new Set((await ChannelService.forWatches(manager, watchIds)).map(({ channel }) => channel.channelId));
      const rest = others.filter(({ channelId, tags }) => tags.length === 0 || meant.has(channelId));
      const after = (channels: Channel[]): Channel | undefined => channels.find(({ position }) => position >= failed.position) ?? channels[0];
      const next = after(rest) ?? (isSerious(message) ? after(others) : undefined);
      if (!next) return false;
      if (!rest.includes(next)) {
        const { PANEL_URL } = serverEnv();
        await ChannelService.queue(manager, [next], { kind: message.kind, subject: `A message through "${failed.name}" could not be sent`, text: `What it says is in the panel: ${PANEL_URL}\n\nThis came through "${next.name}", because "${failed.name}" does not work.\n`, data: {} }, incidentId, new Date(), messageId, true);
        return true;
      }
      const text = `${message.text}\nThis came through "${next.name}", because "${failed.name}" does not work: ${error}\n`;
      await ChannelService.queue(manager, [next], { ...message, text }, incidentId, new Date(), messageId, true);
      return true;
    });
  }
}
