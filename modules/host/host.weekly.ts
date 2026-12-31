import 'server-only';
import { parseExpression } from 'cron-parser';
import { MoreThanOrEqual } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource } from '@/libs/typeorm';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { concerns } from '@/modules/maintenance/maintenance.window';
import { Watch } from '@/modules/watch/entities/Watch';
import { AgreedState } from './entities/AgreedState';
import { Host } from './entities/Host';
import { STATES } from './host.topics';

/** Later than this it is not sent any more. */
const LATE_MS = 2 * 86_400_000;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const many = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

export type WeekOfHost = { name: string; news: string[]; open: string[] };
/** Names of things only, as in every message; what exactly is in the panel. */
export function weekMessage(hosts: WeekOfHost[], link: string): Message {
  const block = (title: string, part: (host: WeekOfHost) => string[]): string[] => {
    const lines = hosts.flatMap((host) => part(host).map((line) => `- ${oneLine(host.name)}: ${line}`));
    return lines.length > 0 ? [[title, ...lines].join('\n')] : [];
  };
  const open = hosts.reduce((sum, host) => sum + host.open.length, 0);
  const parts = [...block('Still open:', (host) => host.open), ...block('New in the last seven days:', (host) => host.news)];
  return {
    kind: 'WEEKLY', subject: open > 0 ? `Your servers this week: ${many(open, 'thing')} still open` : 'Your servers this week: nothing open',
    text: [...(parts.length > 0 ? parts : ['Nothing was new, and nothing is open.']), `Panel: ${link}`].join('\n\n') + '\n', data: { week: { open, hosts } },
  };
}

/** On Mondays at nine, on the clock of TIME_ZONE. Asked every minute, sent once. */
export async function tellWeek(now = new Date()): Promise<void> {
  const { TIME_ZONE: tz, PANEL_URL } = serverEnv();
  const dueAt = parseExpression('0 9 * * 1', { currentDate: new Date(now.getTime() + 1), tz }).prev().toDate();
  if (now.getTime() - dueAt.getTime() > LATE_MS) return;
  const from = new Date(dueAt.getTime() - 7 * 86_400_000);
  await (await systemDataSource()).transaction(async (manager) => {
    if (await manager.existsBy(Delivery, { deliveryKind: 'WEEKLY', createdAt: MoreThanOrEqual(dueAt) })) return;
    const channels = await manager.findBy(Channel, { isActive: true, isMonthly: true, channelKind: 'EMAIL' });
    const hosts = await manager.find(Host, { order: { name: 'ASC' } });
    // One that was added today has no week to look back on.
    if (channels.length === 0 || !hosts.some(({ createdAt }) => createdAt < dueAt)) return;
    const watches = await manager.find(Watch, { where: { watchKind: 'HOST', isPaused: false }, order: { name: 'ASC' } });
    const failed: { hostId: string; name: string; n: number }[] = await manager.query(`SELECT w."hostId", w."name", count(*)::int AS n FROM "incident_watch" i JOIN "watch" w USING ("watchId") WHERE w."watchKind" = 'HOST' AND i."downSince" >= $1 GROUP BY 1, 2 ORDER BY 2`, [from]);
    const seen: { hostId: string; kind: string; n: number; fresh: number }[] = await manager.query(`SELECT "hostId", "kind", count(*)::int AS n, count(*) FILTER (WHERE "isNew")::int AS fresh FROM "event" WHERE "at" >= $1 GROUP BY 1, 2`, [from]);
    const weeks: (WeekOfHost & { hostId: string })[] = [];
    for (const { hostId, name } of hosts) {
      const versions = await manager.find(AgreedState, { where: { hostId }, order: { agreedAt: 'DESC' }, select: { topic: true, agreedAt: true, agreedBy: true, note: true } });
      const agreed = versions.filter(({ agreedBy, agreedAt }) => agreedBy !== null && agreedAt >= from);
      const unseen = Object.keys(STATES).filter((topic) => versions.find((one) => one.topic === topic)?.agreedBy === null);
      const [logins, roots, starts] = ['LOGIN', 'ROOT', 'RESTART'].map((kind) => seen.find((row) => row.hostId === hostId && row.kind === kind));
      weeks.push({
        hostId, name,
        open: [
          ...watches.filter((watch) => watch.hostId === hostId && (watch.watchState === 'DOWN' || watch.watchState === 'SLOW')).map((watch) => `${oneLine(watch.name)}: ${watch.watchState === 'DOWN' ? 'in trouble' : 'needs attention'}`),
          ...(unseen.length > 0 ? [`found, and nobody has looked through it yet: ${unseen.map((topic) => STATES[topic]!.name).join(', ')}`] : []),
        ],
        news: [
          ...failed.filter((row) => row.hostId === hostId).map((row) => `${oneLine(row.name)}: ${many(row.n, 'incident')}`),
          ...agreed.map(({ topic, agreedBy, note }) => `${STATES[topic]?.name ?? topic}: ${agreedBy} agreed to a change${note && ` (${oneLine(note)})`}`),
          ...(logins ? [`${many(logins.n, 'login')}${logins.fresh > 0 ? `, ${logins.fresh} of them never seen before` : ''}`] : []),
          ...(roots?.fresh ? [`root rights used by ${many(roots.fresh, 'account')} for the first time`] : []),
          ...(starts ? [`started ${starts.n === 1 ? 'once' : `${starts.n} times`}`] : []),
        ],
      });
    }
    // Each channel hears only of the servers it is for, as with every other message.
    const tagsOf = await manager.find(Watch, { where: { watchKind: 'HOST' }, relations: { site: true } });
    for (const channel of channels) {
      const own = weeks.filter(({ hostId }) => channel.tags.length === 0 || tagsOf.some((watch) => watch.hostId === hostId && concerns(channel.tags, watch.site.tags))).map(({ name, open, news }) => ({ name, open, news }));
      if (own.length > 0) await ChannelService.queue(manager, [channel], weekMessage(own, PANEL_URL), null, now);
    }
  });
}
