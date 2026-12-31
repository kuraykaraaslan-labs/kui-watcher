import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { PageChange } from '@/modules/page/entities/PageChange';
import { PageSnapshot } from '@/modules/page/entities/PageSnapshot';
import { ListChangesDTO, LookDTO, PageWatchDTO, type PageWatchForm } from '@/modules/page/page.dto';
import { tellCollected } from '@/modules/page/page.keeper';
import PageService from '@/modules/page/page.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { WatchSettingsDTO } from '@/modules/watch/watch.dto';
import { createAdmin } from './user';
import { serve, startFetcher, watchOf } from './world';
import { Incident } from '@/modules/incident/entities/Incident';

const ARTICLE = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} of a page that says something</p>`).join('');
const html = (content: string) => `<html><head><title>Shop</title><link rel="alternate" type="application/rss+xml" href="/feed.xml" title="News"></head><body><nav>Menu</nav><main id="content">${ARTICLE}${content}</main></body></html>`;

/** A site whose page can be changed, and a worker that looks when it is told to. */
async function world(input: Partial<PageWatchForm> = {}, first = html('<p id="price">Tea costs 4 TL</p>')) {
  const site = { body: first, status: 200, type: 'text/html; charset=utf-8', headers: {} as Record<string, string>, robots: '', asked: [] as (string | undefined)[], turn: null as null | ((n: number) => string), n: 0 };
  const address = await serve('21', (request, response) => {
    if (request.url === '/robots.txt') { response.statusCode = site.robots ? 200 : 404; response.end(site.robots); return; }
    site.asked.push(request.headers['if-none-match']);
    const isKnown = site.headers.etag && request.headers['if-none-match'] === site.headers.etag;
    response.writeHead(isKnown ? 304 : site.status, { 'Content-Type': site.type, ...site.headers });
    response.end(isKnown ? undefined : site.turn ? site.turn(site.n++) : site.body);
  });
  await CheckService.keepDays();
  await startFetcher(['21']);
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  const settings = (more: Partial<PageWatchForm> = {}) => PageWatchDTO.parse({ siteName: 'Tea shop', name: 'Prices', url: `${address}/shop?key=very-secret`, ...input, ...more });
  const watchId = await PageService.add(settings(), userId);
  const keeper = new WatchKeeper(new AbortController().signal);
  /** As if the time had come. */
  const look = async (times = 1): Promise<Watch> => {
    for (let i = 0; i < times; i++) { await WatchService.checkNow(watchId); await keeper.round(); await keeper.settled(); }
    return watchOf(watchId);
  };
  const changes = async () => (await systemRepository(PageChange)).find({ order: { foundAt: 'ASC' } });
  const messages = async () => (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } });
  await look(2);
  return { site, address, userId, watchId, look, changes, messages, settings };
}

it('one message for a real change, and none for the first look, a page loaded by half, or nothing new', async () => {
  const { site, watchId, look, changes, messages } = await world();
  expect(await watchOf(watchId)).toMatchObject({ watchState: 'UP', pageMemory: { baseId: expect.any(String), pendingId: null } });
  const usual = site.body;
  // Another text once, and the old one a minute later.
  site.body = html('');
  const doubtful = await look();
  expect(doubtful.nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(50_000);
  expect(doubtful.nextCheckAt!.getTime() - Date.now()).toBeLessThan(61_000);
  site.body = usual;
  await look(3);
  expect([(await changes()).length, (await messages()).length]).toEqual([0, 0]);

  site.body = html('<p id="price">Tea costs 5 TL</p><p>Coffee &lt;b&gt;now&lt;/b&gt; too</p>');
  site.headers = { etag: '"2"' };
  await look(2);
  expect(await changes()).toMatchObject([{ addedText: 'Tea costs 5 TL\nCoffee <b>now</b> too', removedText: 'Tea costs 4 TL', isRead: false }]);
  const [message] = await messages();
  expect(message).toMatchObject({ deliveryKind: 'CHANGE', subject: 'Tea shop, Prices: changed', text: expect.stringContaining('+ Tea costs 5 TL') });
  expect(message!.text).not.toContain('very-secret');
  await look(2);
  // From then on the other side only has to say "nothing new".
  expect(site.asked.at(-1)).toBe('"2"');
  expect([(await changes()).length, (await messages()).length]).toEqual([1, 1]);
}, 40_000);

it('a captcha, an error page, a sign-in and a changed layout are told once, never as a change', async () => {
  const { site, look, changes, messages } = await world({ parts: ['#price'] });
  const usual = site.body;
  const wrong: [string, () => void][] = [
    ['BLOCKED', () => { site.body = '<html><body><p>Are you a person?</p><div class="g-recaptcha"></div></body></html>'; }],
    ['STATUS', () => { site.status = 500; site.body = html('<p id="price">Error</p>'); }],
    ['PART_MISSING', () => { site.body = html('<p class="new-price">Tea costs 4 TL</p>'); }],
    ['NOT_A_PAGE', () => { site.type = 'application/pdf'; }],
  ];
  let told = 0;
  for (const [reason, happen] of wrong) {
    happen();
    // Again after five minutes and half an hour, before anybody hears of it.
    expect(await look()).toMatchObject({ watchState: 'SUSPECT', lastReason: reason });
    expect((await look(4))).toMatchObject({ watchState: 'DOWN', lastReason: reason });
    expect((await messages()).slice(told).map(({ deliveryKind }) => deliveryKind)).toEqual(['UNREADABLE']);
    Object.assign(site, { body: usual, status: 200, type: 'text/html' });
    expect(await look(3)).toMatchObject({ watchState: 'UP', lastReason: null });
    expect((await messages()).slice(told).map(({ deliveryKind }) => deliveryKind)).toEqual(['UNREADABLE', 'READABLE']);
    told += 2;
  }
  expect([await changes(), await (await systemRepository(Incident)).count()]).toEqual([[], 0]);
}, 60_000);

it('robots.txt is obeyed, and Retry-After too', async () => {
  const { site, look, watchId, settings, userId } = await world();
  Object.assign(site, { status: 429, headers: { 'Retry-After': '7200' } });
  const { nextCheckAt } = await look();
  expect(nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(7_100_000);
  Object.assign(site, { status: 200, headers: {}, robots: 'User-agent: *\nDisallow: /shop' });
  const count = site.asked.length;
  const keeper = new WatchKeeper(new AbortController().signal);
  await WatchService.checkNow(watchId);
  await keeper.round();
  await keeper.settled();
  expect((await watchOf(watchId)).lastReason).toBe('ROBOTS');
  expect(site.asked.length).toBe(count);
  await PageService.change(watchId, settings({ respectRobots: false }), userId);
  expect((await look()).lastReason).toBeNull();
}, 40_000);

it('what is different at every look is learned, ignored on request, and otherwise does not hide a real change', async () => {
  const { site, look, changes, messages, address, watchId, userId } = await world({}, html(''));
  let price = 'Tea costs 4 TL';
  site.turn = (n) => html(`<p>Visitors today: ${1000 + n * 3}</p><p>${price}</p><aside>${['Red cars', 'Old boats', 'New bikes', 'Fast trains', 'Slow buses'][n % 5]}</aside>`);
  const seen = await PageService.look(LookDTO.parse({ url: `${address}/shop`, learn: true }));
  expect(seen).toMatchObject({ title: 'Shop', problem: null, patterns: ['^Visitors\\s+[^\\s]+:\\s+\\d+$'], feeds: [{ url: `${address}/feed.xml`, title: 'News' }] });
  expect(seen.unstable).toContain('Red cars');
  expect(seen.outline.map(({ selector }) => selector)).toContain('#content');
  // Nothing is ignored here: a page that is never the same twice is judged by what stays.
  await look(3);
  expect((await changes()).map(({ addedText }) => addedText)).toEqual(['Tea costs 4 TL']);
  await look(6);
  expect((await changes()).length).toBe(1);
  price = 'Tea costs 5 TL';
  await look(3);
  expect((await changes()).at(-1)).toMatchObject({ addedText: 'Tea costs 5 TL', removedText: 'Tea costs 4 TL' });

  const { items: [change] } = await PageService.list(ListChangesDTO.parse({ show: 'UNREAD' }));
  const { rows } = await PageService.get(change!.changeId);
  const row = rows!.find(({ kind }) => kind === 'CHANGED') as { ignore: string };
  expect(row.ignore).toBe('^Tea\\s+costs\\s+\\d+\\s+TL$');
  await PageService.ignore(change!.changeId, row.ignore, userId);
  price = 'Tea costs 6 TL';
  const told = (await messages()).length;
  await look(6);
  expect([(await changes()).length, (await messages()).length, (await watchOf(watchId)).page!.ignore]).toEqual([2, told, [row.ignore]]);
  expect((await PageService.list(ListChangesDTO.parse({}))).unread).toBe(1);
}, 60_000);

it('small changes add up for "at least so many words", and collected ones wait for the morning', async () => {
  const { site, look, changes, messages } = await world({ rule: 'WORDS', ruleWords: 6, tell: 'DAILY' });
  site.body = html('<p id="price">Tea costs 4 TL</p><p>One two three</p>');
  await look(3);
  expect(await changes()).toEqual([]);
  site.body = html('<p id="price">Tea costs 4 TL</p><p>One two three</p><p>Four five six</p>');
  await look(2);
  expect(await changes()).toMatchObject([{ addedWords: 6, toldAt: null }]);
  const [{ foundAt }] = await changes() as [PageChange];
  const nine = new Date(foundAt);
  nine.setUTCHours(9, 0, 0, 0);
  if (nine <= foundAt) nine.setUTCDate(nine.getUTCDate() + 1);
  await tellCollected(new Date(nine.getTime() - 1_000));
  expect(await messages()).toEqual([]);
  for (const later of [1_000, 60_000, 86_400_000]) await tellCollected(new Date(nine.getTime() + later));
  expect(await messages()).toMatchObject([{ subject: '1 change in 1 page', text: expect.stringContaining('Tea shop, Prices (6 new)') }]);
}, 40_000);

it('hostile content is text, old texts go, and kept changes stay', async () => {
  const { site, look, changes, watchId, userId, settings } = await world();
  site.body = html(`<p>\u202e<script>alert(1)</script>&lt;img src=x onerror=alert(1)&gt;\u0000 ${'x'.repeat(5_000)}</p>`);
  await look(2);
  const [first] = await changes() as [PageChange];
  expect(first.addedText).toMatch(/^<img src=x onerror=alert\(1\)>/);
  expect(first.addedText.length).toBeLessThan(2_100);
  await PageService.mark(first.changeId, { isKept: true });
  const { beforeId, afterId } = first;
  const snapshots = await systemRepository(PageSnapshot);
  const old = { watchId, text: (await snapshots.findOneByOrFail({ snapshotId: afterId! })).text };
  for (let i = 0; i < 60; i++) await snapshots.insert({ ...old, snapshotId: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`, takenAt: new Date(Date.now() + 1_000 + i) });
  site.body = html('<p>Another text again</p>');
  await look(2);
  expect(await snapshots.count()).toBeLessThanOrEqual(53);
  expect(await snapshots.existsBy({ snapshotId: beforeId! })).toBe(true);
  expect((await PageService.get(first.changeId)).rows).not.toBeNull();
  // Wrong selectors and the settings of the other kind are refused.
  await expect(PageService.change(watchId, settings({ parts: ['p['] }), userId)).rejects.toThrow('is not a selector');
  await expect(WatchService.change(watchId, WatchSettingsDTO.parse({ name: 'x', url: 'a.example' }), userId)).rejects.toThrow('of another kind');
  // Another part: the new text is a beginning, not a change.
  const count = (await changes()).length;
  await PageService.change(watchId, settings({ parts: ['#content'] }), userId);
  await look(3);
  expect((await changes()).length).toBe(count);
}, 40_000);
