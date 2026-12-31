import 'server-only';
import { parseExpression } from 'cron-parser';
import { IsNull, MoreThanOrEqual } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource } from '@/libs/typeorm';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Incident } from '@/modules/incident/entities/Incident';
import { duration } from '@/modules/incident/incident.messages';
import { concerns } from '@/modules/maintenance/maintenance.window';
import { Watch } from '@/modules/watch/entities/Watch';
import OverviewService, { untagged, type TaggedPoint } from './overview.service';
import type { Point } from './overview.types';

/** Later than this it is no morning any more. */
const LATE_MS = 4 * 3_600_000;
const MOST = 20;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export type Morning = { open: string[]; attention: Point[]; news: Point[] };
/** Null: there is nothing that was not said before, so nobody gets a mail. */
export function morningMessage({ open, attention, news }: Morning, link: string): Message | null {
  if (open.length === 0 && ![...attention, ...news].some(({ isNew }) => isNew)) return null;
  const block = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : [[title, ...lines.slice(0, MOST).map((line) => `- ${line}`), ...(lines.length > MOST ? [`And ${lines.length - MOST} more.`] : [])].join('\n')]);
  const line = (point: Point): string => `${oneLine(point.title)}: ${oneLine(point.detail)}`;
  const parts = [...block('Down now:', open.map(oneLine)), ...block('Needs attention:', attention.map((point) => `${line(point)}${point.isNew ? ' (new)' : ''}`)), ...block('Since yesterday:', news.map(line))];
  const count = open.length + attention.length;
  return {
    kind: 'MORNING', subject: open.length > 0 ? `This morning: ${open.length} down` : count > 0 ? `This morning: ${count} to look at` : 'This morning: all is well, and something was new',
    text: `${[...parts, `Panel: ${link}`].join('\n\n')}\n`, data: { morning: { open, attention, news } },
  };
}

let lookedAt = 0;
/** At eight, on the clock of TIME_ZONE. Asked every minute, looked at once a day. */
export async function tellMorning(now = new Date()): Promise<void> {
  const { TIME_ZONE: tz, PANEL_URL } = serverEnv();
  const dueAt = parseExpression('0 8 * * *', { currentDate: new Date(now.getTime() + 1), tz }).prev().toDate();
  if (now.getTime() - dueAt.getTime() > LATE_MS || lookedAt >= dueAt.getTime()) return;
  const from = parseExpression('0 8 * * *', { currentDate: dueAt, tz }).prev().toDate();
  const found = await OverviewService.find(now, from);
  await (await systemDataSource()).transaction(async (manager) => {
    // After a restart in the morning.
    if (await manager.existsBy(Delivery, { deliveryKind: 'MORNING', createdAt: MoreThanOrEqual(dueAt) })) return;
    const channels = await manager.findBy(Channel, { isActive: true, isMonthly: true, channelKind: 'EMAIL' });
    const incidents = await manager.find(Incident, { where: { closedAt: IsNull() }, relations: { watches: true }, order: { openedAt: 'ASC' } });
    const tagsOf = new Map((await manager.find(Watch, { relations: { site: true } })).map(({ watchId, site }) => [watchId, site.tags]));
    // Each channel hears only of what it is for, as with every other message.
    for (const channel of channels) {
      const fits = (tags: string[] | undefined): boolean => (tags ? concerns(channel.tags, tags) : channel.tags.length === 0);
      const own = (points: TaggedPoint[]): Point[] => points.filter(({ tags }) => fits(tags)).map(untagged);
      const open = incidents.flatMap(({ openedAt, watches }) => {
        const names = new Set(watches.filter(({ upSince, watchId }) => !upSince && fits(tagsOf.get(watchId ?? ''))).map(({ siteName }) => siteName));
        return names.size > 0 ? [`${[...names].join(', ')}, for ${duration(openedAt, now)}`] : [];
      });
      const message = morningMessage({ open, attention: own(found.attention), news: own(found.news) }, PANEL_URL);
      if (message) await ChannelService.queue(manager, [channel], message, null, now);
    }
  });
  lookedAt = dueAt.getTime();
}
