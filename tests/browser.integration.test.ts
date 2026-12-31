import { expect, it } from 'vitest';
import { systemRepository } from '@/libs/typeorm';
import CheckService from '@/modules/check/check.service';
import { LookDTO, PageWatchDTO, type PageWatchForm } from '@/modules/page/page.dto';
import { PageChange } from '@/modules/page/entities/PageChange';
import PageService from '@/modules/page/page.service';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { createAdmin } from './user';
import { serve, start, startFetcher, watchOf } from './world';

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
  const add = (more: Partial<PageWatchForm>) => PageService.add(PageWatchDTO.parse({ name: 'Page', url: `${address}/`, ...more }), userId);
  const ids = [await add({ browser: {}, siteName: 'Text' }), await add({ browser: { region: '#chart', tolerance: 5 }, siteName: 'Chart' })];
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
