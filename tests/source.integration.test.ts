import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import { ChannelDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import { Delivery } from '@/modules/channel/entities/Delivery';
import CheckService from '@/modules/check/check.service';
import { PageChange } from '@/modules/page/entities/PageChange';
import PageService from '@/modules/page/page.service';
import { LookSourceDTO, SourceWatchDTO, type SourceWatchForm } from '@/modules/source/source.dto';
import SourceService from '@/modules/source/source.service';
import type { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { createAdmin } from './user';
import { serve, startFetcher, watchOf } from './world';

/** A site that answers with whatever the test puts there. */
async function world(input: (address: string) => Partial<SourceWatchForm> & Pick<SourceWatchForm, 'watchKind'>, answers: Record<string, string | Buffer>, types: Record<string, string> = {}) {
  const asked: { url: string; match: unknown }[] = [];
  const address = await serve('21', (request, response) => {
    const body = answers[request.url!];
    asked.push({ url: request.url!, match: request.headers['if-none-match'] });
    response.writeHead(body === undefined ? 404 : 200, { 'Content-Type': types[request.url!] ?? 'text/plain' });
    response.end(body);
  });
  await CheckService.keepDays();
  await startFetcher(['21']);
  const { userId } = await createAdmin();
  await ChannelService.add(ChannelDTO.parse({ name: 'Mail', channelKind: 'EMAIL', to: 'owner@example.com' }), userId);
  const settings = (more: Partial<SourceWatchForm> = {}) => SourceWatchDTO.parse({ name: 'News', siteName: 'Shop', ...input(address), ...more });
  const watchId = await SourceService.add(settings(), userId);
  const keeper = new WatchKeeper(new AbortController().signal);
  const look = async (times = 1): Promise<Watch> => { for (let i = 0; i < times; i++) { await WatchService.checkNow(watchId); await keeper.round(); await keeper.settled(); } return watchOf(watchId); };
  const changes = async () => (await systemRepository(PageChange)).find({ order: { foundAt: 'ASC' } });
  const subjects = async () => (await (await systemRepository(Delivery)).find({ order: { createdAt: 'ASC' } })).map(({ subject }) => subject);
  expect((await look()).lastReason).toBeNull();
  return { address, asked, answers, look, changes, subjects, watchId, userId, settings };
}
const rss = (...items: [string, string][]) => `<rss><channel><title>Shop</title>${items.map(([id, title]) => `<item><guid isPermaLink="false">${id}</guid><link>https://a.example/${id}</link><title>${title}</title></item>`).join('')}</channel></rss>`;

it('FEED: new entries that pass the filter, each once', async () => {
  const { answers, look, changes, subjects, address, watchId } = await world((url) => ({ watchKind: 'FEED', url: `${url}/feed`, without: 'advert' }), { '/feed': rss(['1', 'One'], ['2', 'Two']) });
  expect(await SourceService.look(LookSourceDTO.parse({ watchKind: 'FEED', url: `${address}/feed`, only: 'one' }))).toMatchObject({ problem: null, title: 'Shop', lines: ['One'], total: 2, wanted: 1 });
  answers['/feed'] = rss(['2', 'Two, edited'], ['1', 'One']);
  await look();
  expect(await changes()).toEqual([]);
  answers['/feed'] = rss(['5', 'Five'], ['4', 'An advert'], ['3', 'Three'], ['2', 'Two']);
  await look(2);
  expect(await changes()).toMatchObject([{ summary: '2 new entries', addedText: 'Five - https://a.example/5\nThree - https://a.example/3' }]);
  // Gone for a while and back again is not new.
  answers['/feed'] = rss(['1', 'One']);
  await look();
  expect(await subjects()).toEqual(['Shop, News: 2 new entries']);
  answers['/feed'] = '<html>We moved</html>';
  expect((await look()).lastReason).toBe('NOT_A_PAGE');
  expect((await PageService.get((await changes())[0]!.changeId)).watch.watchKind).toBe('FEED');
  await expect(PageService.ignore((await changes())[0]!.changeId, 'x', watchId)).rejects.toThrow('of another kind');
}, 40_000);

it('SITEMAP: new and gone pages, over several files, and half an answer is no change', async () => {
  const map = (...paths: string[]) => `<urlset>${paths.map((path) => `<url><loc>https://a.example${path}</loc></url>`).join('')}</urlset>`;
  const { answers, look, changes } = await world((url) => ({ watchKind: 'SITEMAP', url: `${url}/sitemap.xml`, without: '/tag/' }), {
    '/a.xml': map('/1', '/2'), '/b.xml': map('/3'), '/sitemap.xml': `<sitemapindex>${['a', 'b'].map((name) => `<sitemap><loc>/${name}.xml</loc></sitemap>`).join('')}</sitemapindex>`,
  });
  const b = answers['/b.xml']!;
  delete answers['/b.xml'];
  expect((await look()).lastReason).toBe('STATUS');
  answers['/b.xml'] = b;
  answers['/a.xml'] = map('/1', '/4', '/tag/x');
  await look();
  expect(await changes()).toEqual([]);
  await look(2);
  expect(await changes()).toMatchObject([{ summary: '1 new page, 1 page gone', addedText: 'https://a.example/4', removedText: 'https://a.example/2' }]);
}, 40_000);

it('VALUE: "below 500" sends one message when it is crossed, and the course is kept', async () => {
  const price = (value: number) => JSON.stringify({ items: [{ price: value }] });
  const { answers, look, changes, subjects, watchId, settings, userId } = await world((url) => ({ watchKind: 'VALUE', url: `${url}/p.json`, path: 'items[0].price', alarm: 'BELOW', limit: 500 }), { '/p.json': price(600) });
  for (const value of [550, 499, 499, 480, 470]) { answers['/p.json'] = price(value); await look(2); }
  expect(await subjects()).toEqual(['Shop, News: 499, below 500']);
  // One slip below is not believed.
  answers['/p.json'] = price(700); await look();
  answers['/p.json'] = price(1); await look();
  answers['/p.json'] = price(700); await look(2);
  expect((await changes()).length).toBe(1);
  expect((await SourceService.values(watchId)).map(({ value }) => value)).toEqual([600, 550, 499, 480, 470, 700]);
  answers['/p.json'] = '{"items":[]}';
  expect((await look()).lastReason).toBe('PART_MISSING');
  await SourceService.change(watchId, settings({ alarm: 'PERCENT', limit: 10 }), userId);
  answers['/p.json'] = price(700); await look();
  for (const value of [660, 640, 600]) { answers['/p.json'] = price(value); await look(2); }
  expect((await subjects()).slice(1)).toEqual(['Shop, News: 600 instead of 700']);
}, 60_000);

it('VALUE of a page, and FILE with and without a text', async () => {
  const { answers, look, subjects, changes, address, userId } = await world((url) => ({ watchKind: 'VALUE', url: `${url}/shop`, selector: '#price' }), { '/shop': '<p id="price">1.299,90 TL</p>', '/list.csv': 'Tea;4\nCoffee;9', '/x.zip': Buffer.from([1, 0]) }, { '/shop': 'text/html', '/list.csv': 'text/csv', '/x.zip': 'application/zip' });
  expect(await SourceService.look(LookSourceDTO.parse({ watchKind: 'VALUE', url: `${address}/shop`, selector: '#price' }))).toMatchObject({ lines: ['1.299,90 TL'], number: 1299.9 });
  answers['/shop'] = '<p id="price">1.199,90 TL</p>';
  await look(2);
  expect(await subjects()).toEqual(['Shop, News: 1.199,90 TL instead of 1.299,90 TL']);
  const keeper = new WatchKeeper(new AbortController().signal);
  const ids = await Promise.all(['/list.csv', '/x.zip'].map((path) => SourceService.add(SourceWatchDTO.parse({ watchKind: 'FILE', url: address + path, name: path, siteName: 'Files' }), userId)));
  const both = async () => { for (const id of ids) { await WatchService.checkNow(id); await keeper.round(); await keeper.settled(); } };
  await both();
  answers['/list.csv'] = 'Tea;5\nCoffee;9'; answers['/x.zip'] = Buffer.alloc(3_000);
  await both(); await both(); await both();
  const files = (await changes()).slice(1).sort((a, b) => b.addedText.length - a.addedText.length);
  expect(files).toMatchObject([{ summary: 'new version, 14 bytes', addedText: 'Tea;5', removedText: 'Tea;4' }, { summary: 'new version, 3 KB instead of 2 bytes', addedText: '' }]);
  expect((await PageService.get(files[0]!.changeId)).rows).toMatchObject([{ kind: 'CHANGED', ignore: null }, { kind: 'SAME' }]);
}, 60_000);
