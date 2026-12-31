import 'server-only';
import { parseExpression } from 'cron-parser';
import { MoreThanOrEqual } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource } from '@/libs/typeorm';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Watch } from '@/modules/watch/entities/Watch';
import { isPublished } from '@/modules/watch/watch.types';
import { percent, sumUp, uptimeOf } from './history.decide';
import HistoryService from './history.service';

/** Later than this it is not sent any more, for example if the watcher was installed on the tenth. */
const LATE_MS = 3 * 86_400_000;
const MOST = 200;
const SLOWEST = 5;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export type MonthLine = { name: string; uptime: number | null; downMs: number; failures: number; medianMs: number | null };
export function monthMessage(month: string, lines: MonthLine[], incidents: number, changes: number, link: string): Message {
  const minutes = (ms: number): string => { const all = Math.round(ms / 60_000); return all < 60 ? `${all} min` : `${Math.floor(all / 60)} h ${all % 60} min`; };
  const byTrouble = [...lines].sort((a, b) => (a.uptime ?? 2) - (b.uptime ?? 2) || a.name.localeCompare(b.name));
  const slowest = lines.flatMap(({ name, medianMs }) => (medianMs === null ? [] : [{ name, medianMs }])).sort((a, b) => b.medianMs - a.medianMs).slice(0, SLOWEST);
  const text = [
    `${incidents === 0 ? 'No incidents' : incidents === 1 ? '1 incident' : `${incidents} incidents`}, ${changes === 1 ? '1 change' : `${changes} changes`} on pages.`,
    ['Uptime, the worst first:', ...byTrouble.slice(0, MOST).map(({ name, uptime, downMs, failures }) => `- ${percent(uptime)}  ${name}${failures > 0 ? ` (down ${failures === 1 ? 'once' : `${failures} times`}, ${minutes(downMs)})` : ''}`), ...(lines.length > MOST ? [`and ${lines.length - MOST} more`] : [])].join('\n'),
    ...(slowest.length > 0 ? [['The slowest, by their usual answer:', ...slowest.map(({ name, medianMs }) => `- ${medianMs} ms  ${name}`)].join('\n')] : []),
    `Panel: ${link}`,
  ].join('\n\n') + '\n';
  return { kind: 'MONTHLY', subject: `Your sites in ${month}`, text, data: { month: { name: month, incidents, changes } } };
}

/** On the first day at nine, on the clock of TIME_ZONE, about the month before. Asked every minute, sent once. */
export async function tellMonth(now = new Date()): Promise<void> {
  const { TIME_ZONE: tz, PANEL_URL } = serverEnv();
  const before = (rule: string, at: Date): Date => parseExpression(rule, { currentDate: new Date(at.getTime() + 1), tz }).prev().toDate();
  const dueAt = before('0 9 1 * *', now);
  if (now.getTime() - dueAt.getTime() > LATE_MS) return;
  const to = before('0 0 1 * *', dueAt);
  const from = before('0 0 1 * *', new Date(to.getTime() - 2));
  await (await systemDataSource()).transaction(async (manager) => {
    if (await manager.existsBy(Delivery, { deliveryKind: 'MONTHLY', createdAt: MoreThanOrEqual(dueAt) })) return;
    const channels = await manager.findBy(Channel, { isActive: true, isMonthly: true, channelKind: 'EMAIL' });
    if (channels.length === 0) return;
    const all = await manager.find(Watch, { relations: { site: true }, where: { isPaused: false } });
    const watches = all.filter(({ watchKind, health }) => !isPublished(watchKind) && (!health || health.topic === 'REPORTS'));
    const spans = await HistoryService.spans(watches.map(({ watchId }) => watchId), from);
    const known = watches.filter(({ watchId }) => spans.get(watchId)!.some(({ since }) => since < to));
    if (known.length === 0) return;
    const speeds: { watchId: string; medianMs: number }[] = await manager.query(`SELECT "watchId", round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "medianMs"))::int AS "medianMs" FROM "check_day" WHERE "startsAt" >= $1 AND "startsAt" < $2 AND "watchId" = ANY($3) AND "medianMs" IS NOT NULL GROUP BY 1`, [from, to, known.map(({ watchId }) => watchId)]);
    const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: tz }).format(from);
    // Each channel hears only of what it is for, as with every other message.
    for (const { channel, watchIds } of await ChannelService.forWatches(manager, all.map(({ watchId }) => watchId))) {
      const own = new Set(watchIds);
      const lines = known.filter(({ watchId }) => own.has(watchId)).map(({ watchId, name, site, watchKind }): MonthLine => {
        const times = spans.get(watchId)!;
        const sums = sumUp(times, from, to);
        return {
          name: oneLine(`${site.name}, ${name}`), uptime: uptimeOf(sums), downMs: sums.downMs, failures: times.filter(({ kind, since, until }) => kind === 'DOWN' && since < to && (!until || until > from)).length,
          medianMs: watchKind === 'HTTP' ? speeds.find((row) => row.watchId === watchId)?.medianMs ?? null : null,
        };
      });
      if (lines.length === 0 || !channels.some(({ channelId }) => channelId === channel.channelId)) continue;
      const count = async (sql: string): Promise<number> => (await manager.query(sql, [from, to, watchIds]) as { n: number }[])[0]!.n;
      const incidents = await count('SELECT count(*)::int AS n FROM "incident" i WHERE "openedAt" >= $1 AND "openedAt" < $2 AND EXISTS (SELECT 1 FROM "incident_watch" w WHERE w."incidentId" = i."incidentId" AND w."watchId" = ANY($3))');
      const changes = await count('SELECT count(*)::int AS n FROM "page_change" WHERE "foundAt" >= $1 AND "foundAt" < $2 AND "watchId" = ANY($3)');
      await ChannelService.queue(manager, [channel], monthMessage(month, lines, incidents, changes, PANEL_URL), null, now);
    }
  });
}
