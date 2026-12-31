import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import CheckService from '@/modules/check/check.service';
import { LookDTO, PageWatchDTO, type PageWatchForm } from '@/modules/page/page.dto';
import { PageChange } from '@/modules/page/entities/PageChange';
import PageService from '@/modules/page/page.service';
import { Picture } from '@/modules/picture/entities/Picture';
import PictureService from '@/modules/picture/picture.service';
import { isPicture } from '@/modules/picture/picture.webp';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { createAdmin } from './user';
import { add, serve, start, startFetcher, watchOf } from './world';

/** With a real browser, if there is one: BROWSER_PATH=/path/to/chrome-headless-shell */
const { BROWSER_PATH } = process.env;
const BROWSER_SOCKET = process.env.BROWSER_SOCKET = process.env.FETCHER_SOCKET!.replace('fetcher', 'browser');

it('refuses a browser more often than every 15 minutes', () => {
  const input = { name: 'x', url: 'https://example.com/', browser: {} };
  expect(PageWatchDTO.safeParse({ ...input, intervalSeconds: 600 }).error!.issues[0]!.path).toEqual(['intervalSeconds']);
  expect(PageWatchDTO.safeParse({ ...input, rhythm: 'TIMES', schedule: '*/10 * * * *', timeZone: 'UTC' }).error!.issues[0]!.path).toEqual(['schedule']);
  expect(PageWatchDTO.safeParse({ ...input, intervalSeconds: 900 }).success).toBe(true);
});

it.skipIf(!BROWSER_PATH)('a page without any text in its HTML, and a chart, are followed', async () => {
  const [state, asked] = [{ price: 4, color: '#0a0' }, [] as string[]];
  const address = await serve('21', (request, response) => {
    asked.push(request.url!);
    if (request.url === '/robots.txt') { response.end(''); return; }
    response.setHeader('Content-Type', 'text/html');
    response.end(`<title>Shop</title><div id="app"></div><div id="chart" style="width:300px;height:100px;background:${state.color}"></div><script>document.querySelector('#app').textContent = 'What the shop says: tea costs ' + ${state.price} + ' TL';</script>`);
  });
  await CheckService.keepDays();
  await startFetcher(['21']);
  const plain = await PageService.look(LookDTO.parse({ url: `${address}/` }));
  expect(plain).toMatchObject({ needsBrowser: true, hasBrowser: true, lineCount: 0 });
  await expect(PageService.look(LookDTO.parse({ url: `${address}/`, browser: {} }))).rejects.toThrow('no browser');
  const browser = start('browser/index.ts', { BROWSER_SOCKET, BROWSER_PATH, FETCHER_ALLOWED_TARGETS: testAddress('21'), LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH });
  await expect.poll(browser.output, { timeout: 15_000 }).toContain('Browser process started');
  expect(await PageService.look(LookDTO.parse({ url: `${address}/`, browser: { waitFor: '#app' } }))).toMatchObject({ problem: null, title: 'Shop', lines: ['What the shop says: tea costs 4 TL'], needsBrowser: false });

  const { userId } = await createAdmin();
  const addPage = (more: Partial<PageWatchForm>) => PageService.add(PageWatchDTO.parse({ name: 'Page', url: `${address}/`, ...more }), userId);
  const ids = [await addPage({ browser: {}, siteName: 'Text' }), await addPage({ browser: { region: '#chart', tolerance: 5 }, siteName: 'Chart' })];
  const keeper = new WatchKeeper(new AbortController().signal);
  const look = async () => { for (const id of ids) await WatchService.checkNow(id); for (let i = 0; i < ids.length; i++) { await keeper.round(); await keeper.settled(); } };
  const changes = async () => (await systemRepository(PageChange)).find({ relations: { watch: { site: true } }, order: { foundAt: 'ASC' } });
  await look(); await look();
  for (const id of ids) expect(await watchOf(id)).toMatchObject({ watchState: 'UP', lastReason: null });
  state.price = 5;
  await look(); await look();
  const found = await changes();
  expect(found.map(({ addedText }) => addedText)).toEqual(['What the shop says: tea costs 5 TL', 'What the shop says: tea costs 5 TL']);
  expect((await PageService.get(found[0]!.changeId)).shots).toEqual({ before: true, after: true });
  expect((await PageService.shot(found[0]!.changeId, 'after')).subarray(0, 3).toString('hex')).toBe('ffd8ff');
  state.color = '#a00';
  await look(); await look(); await look();
  const pictures = (await changes()).slice(2);
  expect(pictures.map(({ watch, addedText }) => [watch.site.name, addedText.slice(0, 20)])).toEqual([['Chart', '[Picture of #chart: ']]);
  expect(asked.filter((url) => url === '/robots.txt').length).toBe(2);
}, 150_000);

it.skipIf(!BROWSER_PATH)('shows how a page looks now, and renews that after a change', async () => {
  const state = { isWell: true, asked: [] as (string | undefined)[] };
  const address = await serve('23', (request, response) => {
    if (request.url === '/') state.asked.push(request.headers['x-key'] as string | undefined);
    response.setHeader('Content-Type', 'text/html');
    if (state.isWell) response.end('<h1>Welcome</h1>'); else request.socket.destroy();
  });
  const browser = start('browser/index.ts', { BROWSER_SOCKET, BROWSER_PATH, FETCHER_ALLOWED_TARGETS: testAddress('23'), LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH });
  await expect.poll(browser.output, { timeout: 15_000 }).toContain('Browser process started');
  const watchId = await add(`${address}/`);
  const watches = await systemRepository(Watch);
  let now = new Date();
  const round = () => PictureService.round(() => now);
  const view = async () => (await WatchService.get(watchId)).picture!;
  const later = (hours: number) => { now = new Date(now.getTime() + hours * 3_600_000); };

  // Not before it is known to work.
  await round();
  expect(await view()).toEqual({ takenAt: null, problem: null, isPossible: true });
  await expect(PictureService.bytes(watchId)).rejects.toThrow('no picture');
  await watches.update({ watchId }, { watchState: 'UP', stateSince: new Date(now.getTime() - 1_000) });
  await round();
  const first = now.toISOString();
  expect(await view()).toEqual({ takenAt: first, problem: null, isPossible: true });
  expect(isPicture(await PictureService.bytes(watchId))).toBe(true);

  // Again after a day, a deployment, or when it is back; not in between.
  const asked = state.asked.length;
  later(1); await round();
  expect(state.asked.length).toBe(asked);
  await PictureService.renew([(await watchOf(watchId)).host], now); await round();
  expect((await view()).takenAt).toBe(now.toISOString());
  later(25); await round();
  const good = now.toISOString();
  expect((await view()).takenAt).toBe(good);

  // One that fails keeps the old one and says so.
  state.isWell = false;
  later(25); await round();
  expect(await view()).toEqual({ takenAt: good, problem: expect.stringMatching(/./) as string, isPossible: true });
  // Another address is another page.
  await watches.update({ watchId }, { url: `${address}/other` });
  expect((await view()).takenAt).toBeNull();
  await (await systemRepository(Site)).delete({ siteId: (await watchOf(watchId)).siteId });
  expect(await (await systemRepository(Picture)).count()).toBe(0);
}, 90_000);
