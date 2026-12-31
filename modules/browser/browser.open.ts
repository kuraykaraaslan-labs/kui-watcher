import { chromium, type Browser, type CDPSession, type Locator, type Page } from 'playwright-core';
import { systemEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { checkedUrl, failureOf, FetchError, keptHeaders } from '@/modules/fetcher/fetcher.fetch';
import type { Guard } from '@/modules/fetcher/fetcher.guard';
import { readInThread } from '@/modules/fetcher/fetcher.reader';
import { MAX_BODY_BYTES, type FetchAnswer, type FetchFailure } from '@/modules/fetcher/fetcher.types';
import { browserPid, descendantsOf, killAll, memoryOf } from './browser.memory';
import { printOf } from './browser.print';
import { hostOf, startProxy } from './browser.proxy';
import { BrowserOrderSchema, PAGE_SECONDS, PICTURE_HEIGHT, PICTURE_WIDTH, type BrowserOrder } from './browser.types';

/** A part of the page, but not more of it than of a whole page: how large it is, the page itself says. */
async function pictureOf(page: Page, region: Locator): Promise<Buffer | null> {
  await region.scrollIntoViewIfNeeded({ timeout: SHOT_MS });
  const box = await region.boundingBox({ timeout: SHOT_MS });
  if (!box || box.width < 1 || box.height < 1) return null;
  const scrolled: unknown = await page.evaluate(() => [window.scrollX, window.scrollY]);
  const [left, top] = (Array.isArray(scrolled) ? scrolled : []).map((value) => (Number.isFinite(value) ? Number(value) : 0));
  const clip = { x: Math.max(0, box.x + (left ?? 0)), y: Math.max(0, box.y + (top ?? 0)), width: Math.min(box.width, WIDTH), height: Math.min(box.height, MOST_HEIGHT) };
  return page.screenshot({ fullPage: true, clip, animations: 'disabled', scale: 'css', timeout: SHOT_MS });
}

export type BrowserMeans = { path: string; proxyPort: number; memoryMb: number; seconds?: number };

const WIDTH = 1280;
const LOOK_HEIGHT = (WIDTH * PICTURE_HEIGHT) / PICTURE_WIDTH;
const MOST_HEIGHT = 4_000;
const MOST_SHOT_BYTES = 3 * 1024 * 1024;
const CLICK_MS = 5_000;
const WAIT_MS = 20_000;
const QUIET_MS = 8_000;
const SHOT_MS = 10_000;
const NOT_NEEDED = ['image', 'font', 'media'];
const ARGS = [
  // No way around the proxy.
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic', '--dns-prefetch-disable',
  '--disable-gpu', '--disable-extensions', '--js-flags=--max-old-space-size=384', '--renderer-process-limit=2', '--disk-cache-size=1',
];

/** Evaluated beside the page, in a world where its scripts have changed nothing. */
async function ownWorld(session: CDPSession): Promise<(expression: string) => Promise<unknown>> {
  return async (expression) => {
    const { frameTree } = await session.send('Page.getFrameTree');
    const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
    return (await session.send('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true })).result.value as unknown;
  };
}

/** The page has nothing more to load, and its text stays the same. */
async function settle(page: Page, ask: (expression: string) => Promise<unknown>): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: QUIET_MS }).catch(() => undefined);
  let last: unknown = null;
  for (let i = 0; i < 6; i++) {
    const now = await ask('document.body ? document.body.innerText.length : 0');
    if (now === last) return;
    last = now;
    await page.waitForTimeout(500);
  }
}

function reasonOf(message: string): [FetchFailure, string] {
  const code = /net::(ERR_\w+)/.exec(message)?.[1] ?? '';
  if (/CERT|SSL/.test(code)) return ['CERTIFICATE', `The certificate is not accepted (${code})`];
  if (code === 'ERR_TOO_MANY_REDIRECTS') return ['TOO_MANY_REDIRECTS', 'It leads in circles'];
  if (/Download is starting/.test(message)) return ['BAD_ANSWER', 'This is a file, not a page'];
  return ['CONNECTION_LOST', `The page could not be loaded${code ? ` (${code})` : ''}`];
}

/** One page in a browser of its own, which is gone afterwards with everything in it. Like the fetcher, it never throws. */
export async function openPage(input: BrowserOrder, guard: Guard, stopped: AbortSignal, { path, proxyPort, memoryMb, seconds = PAGE_SECONDS }: BrowserMeans): Promise<FetchAnswer> {
  const order = BrowserOrderSchema.parse(input);
  const begin = performance.now();
  const timeout = AbortSignal.timeout(seconds * 1000);
  const ended = new AbortController();
  const signal = AbortSignal.any([stopped, timeout, ended.signal]);
  const answer: FetchAnswer = {
    url: order.url, redirects: 0, address: null, status: null, headers: {}, text: '', page: null, extract: null, extractProblem: null, certificate: null, shot: null, print: null, size: 0, isCut: false, found: [],
    steps: { name: null, connect: null, tls: null, firstByte: null, total: 0 }, failure: null,
  };
  let browser: Browser | undefined;
  let pids: number[] = [];
  let watching: NodeJS.Timeout | undefined;
  let proxy: Awaited<ReturnType<typeof startProxy>> | undefined;
  try {
    checkedUrl(order.url, undefined, 'ADDRESS_REFUSED');
    proxy = await startProxy(guard, proxyPort, signal, hostOf(order.url));
    const { port, username, password, problems, addresses } = proxy;
    browser = await chromium.launch({ executablePath: path, chromiumSandbox: true, proxy: { server: `http://127.0.0.1:${port}`, username, password }, args: ARGS, env: systemEnv(), handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, timeout: seconds * 1000 });
    const root = await browserPid();
    // Whatever stops it, all of its processes end at once, and then every wait below ends with an error.
    const kill = (): void => { killAll(pids); };
    signal.addEventListener('abort', kill, { once: true });
    const look = async (): Promise<void> => {
      if (root === null || ended.signal.aborted) return;
      pids = await descendantsOf(root);
      if (signal.aborted) return kill();
      if (await memoryOf(pids) > memoryMb * 1024 * 1024) { ended.abort(new FetchError('BAD_ANSWER', `The page needs more than ${memoryMb} MB of memory`)); return; }
      watching = setTimeout(() => void look(), 200);
    };
    await look();

    const context = await browser.newContext({ viewport: { width: WIDTH, height: order.look ? LOOK_HEIGHT : 900 }, acceptDownloads: false, serviceWorkers: 'block', userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36 kui-watcher/0.1` });
    // The picture of a part would be nothing without its images.
    const leftOut = order.look ? ['media'] : order.region ? [] : NOT_NEEDED;
    if (leftOut.length > 0) await context.route('**/*', (route) => (leftOut.includes(route.request().resourceType()) ? route.abort() : route.continue()).catch(() => undefined));
    const page = await context.newPage();
    context.on('page', (other) => { if (other !== page) void other.close().catch(() => undefined); });
    page.on('crash', () => ended.abort(new FetchError('BAD_ANSWER', 'The page made the browser crash')));

    const response = await page.goto(order.url, { waitUntil: 'domcontentloaded', timeout: 0 }).catch((error: Error) => {
      if (signal.aborted) throw error;
      const url = URL.parse(page.url())?.host ? page.url() : order.url;
      const known = problems.get(hostOf(url)) ?? [...problems.values()].at(-1);
      if (known) { answer.failure = known; return null; }
      throw new FetchError(...reasonOf(error.message));
    });
    // Without encryption the refusal of the proxy looks like an answer of the site.
    const refused = response?.status() === 502 ? problems.get(hostOf(response.url())) : undefined;
    if (refused) answer.failure = refused;
    else if (response) {
      if (order.clickAway) await page.locator(`css=${order.clickAway}`).first().click({ timeout: CLICK_MS }).catch(() => undefined);
      const isThere = !order.waitFor || await page.locator(`css=${order.waitFor}`).first().waitFor({ timeout: WAIT_MS }).then(() => true, () => false);
      signal.throwIfAborted();
      const session = await context.newCDPSession(page);
      const ask = await ownWorld(session);
      await settle(page, ask);
      if (order.look) {
        Object.assign(answer, { url: page.url(), status: response.status(), address: addresses.get(hostOf(page.url())) ?? null });
        // Made smaller by the browser itself, so nobody else has to open what a stranger drew.
        const taken = session.send('Page.captureScreenshot', { format: 'webp', quality: 75, clip: { x: 0, y: 0, width: WIDTH, height: LOOK_HEIGHT, scale: PICTURE_WIDTH / WIDTH } });
        answer.shot = (await Promise.race([taken, page.waitForTimeout(SHOT_MS).then(() => null)]))?.data ?? null;
        signal.throwIfAborted();
        answer.steps.total = Math.round(performance.now() - begin);
        return answer;
      }
      const html = String(await ask(`document.documentElement.outerHTML.slice(0, ${MAX_BODY_BYTES})`) ?? '');
      let redirects = 0;
      for (let from = response.request().redirectedFrom(); from; from = from.redirectedFrom()) redirects++;
      Object.assign(answer, { url: page.url(), redirects, status: response.status(), headers: keptHeaders(await response.allHeaders()), text: html.slice(0, 2_048), size: Buffer.byteLength(html), address: addresses.get(hostOf(page.url())) ?? null });
      const text = await readInThread({ body: Buffer.from(html), contentType: 'text/html; charset=utf-8', base: page.url(), order: order.read }).catch((error: Error) => { throw new FetchError('BAD_ANSWER', error.message); });
      const region = order.region ? page.locator(`css=${order.region}`).first() : null;
      const picture = region && await pictureOf(page, region).catch(() => null);
      if (picture) answer.print = printOf(picture);
      answer.page = { ...text, isMissing: text.isMissing || !isThere || (region !== null && !picture) };
      const shot = await page.screenshot({ type: 'jpeg', quality: 50, fullPage: true, clip: { x: 0, y: 0, width: WIDTH, height: MOST_HEIGHT }, animations: 'disabled', scale: 'css', timeout: SHOT_MS }).catch(() => null);
      if (shot && shot.length <= MOST_SHOT_BYTES) answer.shot = shot.toString('base64');
    }
    signal.throwIfAborted();
  } catch (error) {
    const known = ended.signal.aborted ? ended.signal.reason as unknown : error;
    if (!(known instanceof FetchError) && !signal.aborted) logger.warn('A page could not be opened in the browser', error);
    Object.assign(answer, { page: null, shot: null, print: null, failure: failureOf(known, 'BODY', timeout, seconds) });
  } finally {
    ended.abort();
    clearTimeout(watching);
    // A browser that does not want to end is ended.
    if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((resolve) => { setTimeout(resolve, 3_000); })]);
    killAll(pids);
    proxy?.close();
  }
  answer.steps.total = Math.round(performance.now() - begin);
  return answer;
}
