import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Check } from '@/modules/check/entities/Check';
import CheckService from '@/modules/check/check.service';
import { CheckDay } from '@/modules/history/entities/CheckDay';
import { WatchSpan } from '@/modules/history/entities/WatchSpan';
import { tellMonth } from '@/modules/history/history.monthly';
import HistoryService from '@/modules/history/history.service';
import { Incident } from '@/modules/incident/entities/Incident';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import { MaintenanceDTO } from '@/modules/maintenance/maintenance.dto';
import { StatusPageDTO } from '@/modules/status_page/status_page.types';
import StatusPageService from '@/modules/status_page/status_page.service';
import { PublicStatus } from '@/modules/status_page/ui/PublicStatus';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { createAdmin } from './user';
import { add, serve, startFetcher, watchOf } from './world';

const MINUTE = 60_000;

it('the uptime of a month equals one counted by hand from its incidents', async () => {
  const id = await add('https://one.example.com/');
  const { manager } = await systemDataSource();
  const month = Date.parse('2030-04-01T00:00:00Z');
  const at = (minutes: number): Date => new Date(month + minutes * MINUTE);
  await HistoryService.note(manager, id, 'UP', at(-500));
  // By hand: every incident with its beginning and end, in minutes of the month.
  const incidents = [[60, 73], [5_000, 5_001], [20_000, 21_440], [43_190, 43_300]] as const;
  for (const [from, to] of incidents) {
    if (from > 30_000) { await HistoryService.noteGap(manager, id, at(30_000)); await HistoryService.note(manager, id, 'UP', at(30_100)); }
    await HistoryService.note(manager, id, 'DOWN', at(from)); await HistoryService.note(manager, id, 'DOWN', at(from + 0.5)); await HistoryService.note(manager, id, 'UP', at(to));
  }
  const whole = 30 * 1_440;
  let [up, down] = [0, 0];
  for (let minute = 0; minute < whole; minute++) {
    if (minute >= 30_000 && minute < 30_100) continue;
    if (incidents.some(([from, to]) => minute >= from && minute < to)) down++; else up++;
  }
  const { windows, days } = await HistoryService.history(id, at(whole), 31);
  expect(windows.find((row) => row.days === 30)).toMatchObject({ upMs: up * MINUTE, downMs: down * MINUTE, unknownMs: 100 * MINUTE, uptime: up / (up + down) });
  expect(days.slice(0, -1).reduce((sum, { downMs }) => sum + downMs, 0)).toBe((13 + 1 + 1_440 + 10) * MINUTE);
  expect(await HistoryService.daysAsCsv(id, at(whole))).toContain('2030-04-01,99.09722,85620,780,0,0,,\r\n');
});

it('what the checks find is written down with the times of the incident, and a pause leaves a gap', async () => {
  let status = 200;
  const url = await serve('21', (_request, response) => { response.statusCode = status; response.end(); });
  await startFetcher(['21']);
  await CheckService.keepDays();
  const { userId } = await createAdmin();
  const keeper = new WatchKeeper(new AbortController().signal);
  const id = await add(`${url}/`);
  const look = async (times = 1): Promise<void> => { for (let i = 0; i < times; i++) { await WatchService.checkNow(id); await keeper.round(); await keeper.settled(); } };
  const spans = async () => (await systemRepository(WatchSpan)).find({ where: { watchId: id }, order: { since: 'ASC' } });
  await look(2);
  status = 500;
  await look(1);
  expect(await spans()).toMatchObject([{ kind: 'UP', until: null }]);
  await look(2);
  status = 200;
  await look(2);
  const [incident] = await (await systemRepository(IncidentWatch)).find();
  const [, down, up] = await spans();
  expect(down).toMatchObject({ kind: 'DOWN', since: incident!.downSince });
  expect(up).toMatchObject({ kind: 'UP', until: null });
  expect(Math.abs(up!.since.getTime() - incident!.upSince!.getTime())).toBeLessThan(1_000);
  await WatchService.setPaused(id, true, userId);
  expect((await spans()).filter(({ until }) => !until)).toEqual([]);
  await WatchService.setPaused(id, false, userId);
  await look();
  // The watcher was away for ten minutes.
  await (await systemDataSource()).query(`UPDATE "watch_span" SET "since" = "since" - interval '1 hour', "until" = "until" - interval '1 hour'`);
  await (await systemDataSource()).query(`UPDATE "watch" SET "nextCheckAt" = now() - interval '10 minutes'`);
  await keeper.round(); await keeper.settled();
  expect((await spans()).slice(-2)).toMatchObject([{ kind: 'UNKNOWN' }, { kind: 'UP', until: null }]);
  expect((await HistoryService.history(id)).windows[0]!.unknownMs).toBeGreaterThan(9.9 * MINUTE);

  // The days are made from the checks, and made again without counting twice.
  for (const totalMs of [100, 200, 300, 900]) await (await systemRepository(Check)).insert({ checkId: randomUUID(), watchId: id, startedAt: new Date(), plannedAt: new Date(), checkResult: 'OK', totalMs });
  for (let i = 0; i < 2; i++) await HistoryService.summarize();
  const [day] = await (await systemRepository(CheckDay)).find();
  expect(day!.checks).toBe(await (await systemRepository(Check)).countBy({ watchId: id }) - (await (await systemRepository(Check)).countBy({ watchId: id, checkResult: 'NOT_MEASURED' })));
  expect(day!.p95Ms).toBeGreaterThan(day!.medianMs!);
}, 60_000);

it('a status page gives away only what was chosen, and nothing before it is published', async () => {
  const { userId } = await createAdmin();
  const { manager } = await systemDataSource();
  const [shown, hidden] = [await add('https://secret-host.example.com/path?key=zebra'), await add('https://other-secret.example.com/')];
  await manager.query(`UPDATE "watch" SET "watchState" = 'DOWN', "stateSince" = now(), "lastDetail" = 'secret detail', "lastReason" = 'TIMEOUT'`);
  const incidentId = randomUUID();
  const now = new Date();
  await (await systemRepository(Incident)).insert({ incidentId, openedAt: now, confirmedAt: now, notifyAt: now, note: 'secret note' });
  for (const watchId of [shown, hidden]) {
    await HistoryService.note(manager, watchId, 'DOWN', new Date(now.getTime() - MINUTE));
    await (await systemRepository(IncidentWatch)).insert({ incidentId, watchId, siteName: 'secret site', watchName: 'secret watch', url: 'https://secret-host.example.com/', downSince: now, reason: 'TIMEOUT', detail: 'secret detail' });
  }
  const page = StatusPageDTO.parse({ title: 'Our services', slug: 'Services', items: [{ watchId: shown, label: 'Shop' }] });
  const id = await StatusPageService.save(null, page, userId);
  expect(await StatusPageService.open('services')).toBeNull();
  await StatusPageService.save(id, { ...page, isPublished: true }, userId);
  const seen = async () => { const open = await StatusPageService.open('services'); return { open, text: JSON.stringify(open) + renderToStaticMarkup(PublicStatus({ page: open! })) }; };
  const first = await seen();
  expect(first.open).toMatchObject({ title: 'Our services', items: [{ label: 'Shop', state: 'DOWN', address: null }], incidents: [{ labels: ['Shop'], until: null, causes: [] }] });
  for (const secret of ['secret', 'example.com', 'zebra', shown, hidden, incidentId, 'Timeout', 'TIMEOUT', 'site 0.']) expect(first.text).not.toContain(secret);

  await StatusPageService.save(id, { ...page, isPublished: true, showsCauses: true }, userId);
  expect((await seen()).open!.incidents[0]!.causes).toHaveLength(1);
  expect((await seen()).text).not.toContain('secret');
  await MaintenanceService.add(MaintenanceDTO.parse({ name: 'secret plan', tags: [], startsAt: new Date(now.getTime() - MINUTE).toISOString(), endsAt: new Date(now.getTime() + 60 * MINUTE).toISOString() }), userId);
  await StatusPageService.save(id, { ...page, isPublished: true }, userId);
  const during = await seen();
  expect(during.open).toMatchObject({ items: [{ state: 'MAINTENANCE' }], maintenances: [{ labels: ['Shop'], from: null }] });
  expect(during.text).not.toContain('secret');
  await StatusPageService.save(id, { ...page, isPublished: false }, userId);
  expect(await StatusPageService.open('services')).toBeNull();
  expect((await watchOf(shown)).watchState).toBe('DOWN');
});

it('one mail about the month before, on its first day', async () => {
  const { userId } = await createAdmin();
  const { manager } = await systemDataSource();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  const [good, bad] = [await add('https://good.example.com/'), await add('https://bad.example.com/')];
  for (const id of [good, bad]) await HistoryService.note(manager, id, 'UP', new Date('2030-04-01T00:00:00Z'));
  await HistoryService.note(manager, bad, 'DOWN', new Date('2030-04-10T00:00:00Z'));
  await HistoryService.note(manager, bad, 'UP', new Date('2030-04-10T07:12:00Z'));
  await (await systemRepository(CheckDay)).insert({ watchId: good, startsAt: new Date('2030-04-05T00:00:00Z'), checks: 10, failures: 0, medianMs: 321, p95Ms: 400 });
  const mails = async () => (await systemRepository(Delivery)).find();
  await tellMonth(new Date('2030-05-01T08:59:00Z'));
  expect(await mails()).toEqual([]);
  for (const time of ['09:00', '09:01', '15:00']) await tellMonth(new Date(`2030-05-01T${time}:00Z`));
  const [mail, ...more] = await mails();
  expect(more).toEqual([]);
  expect(mail).toMatchObject({ subject: 'Your sites in April 2030', deliveryKind: 'MONTHLY' });
  expect(mail!.text).toMatch(/- 99\.000% {2}site \S+, Up \(down once, 7 h 12 min\)\n- 100% {2}site/);
  expect(mail!.text).toContain('- 321 ms  site');
});
