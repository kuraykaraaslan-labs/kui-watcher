// @vitest-environment node
import { createSocket } from 'node:dgram';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { differenceOf, printOf } from './browser.print';
import { isPicture } from '@/modules/picture/picture.webp';
import { openPage } from './browser.open';
import type { BrowserOrder } from './browser.types';

it('sees that a picture is another one, and not that a letter is drawn a little differently', () => {
  const picture = (dots: number, light = 200): Buffer => { const png = new PNG({ width: 480, height: 240 }); png.data.fill(light); for (let i = 0; i < dots * 4; i += 4) png.data.fill(0, i, i + 3); return PNG.sync.write(png); };
  expect(differenceOf(printOf(picture(0)), printOf(picture(0, 203)))).toBe(0);
  expect(differenceOf(printOf(picture(0)), printOf(picture(480 * 60)))).toBeCloseTo(25, 0);
  expect(differenceOf(printOf(picture(0)), '')).toBe(100);
});

/** With a real browser, if there is one: BROWSER_PATH=/path/to/chrome-headless-shell */
const path = process.env.BROWSER_PATH ?? '';
const closing: (() => void)[] = [];
afterEach(() => { for (const close of closing.splice(0)) close(); });
async function serve(handler: RequestListener): Promise<number> {
  const server = createServer(handler);
  closing.push(() => { server.closeAllConnections(); server.close(); });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return (server.address() as AddressInfo).port;
}
/** One server that may be opened, by its exact address, and nothing else on this machine. */
async function site(handler: RequestListener) {
  const port = await serve(handler);
  const open = (order: Partial<BrowserOrder> = {}, means: { memoryMb?: number; seconds?: number } = {}, stopped = new AbortController().signal) => openPage({ url: `http://127.0.0.1:${port}/`, read: {}, ...order }, createGuard([`127.0.0.1:${port}`]), stopped, { path, proxyPort: 0, memoryMb: 700, ...means });
  return { port, open };
}
const html = (body: string): RequestListener => (_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end(body); };

describe.skipIf(!path)('a page in the browser', () => {
  it('is read after its scripts, a click and a wait, with a picture', async () => {
    const asked: string[] = [];
    const { open } = await site((request, response) => {
      asked.push(request.url!);
      if (request.url === '/data') { response.end('Tea costs 4 TL'); return; }
      html(`<title>Shop</title><main id="app"></main><div id="chart" style="width:200px;height:100px;background:#0a0"></div><button id="yes">Accept</button><img src="/big.png"><script>
        document.querySelector('#yes').onclick = async () => { const text = await (await fetch('/data')).text(); setTimeout(() => { document.querySelector('#app').innerHTML = '<p class="price">' + text + '</p>'; }, 700); };</script>`)(request, response);
    });
    const plain = await open({ read: { parts: ['#app'] } });
    expect(plain).toMatchObject({ failure: null, status: 200, page: { title: 'Shop', lines: [] } });
    const answer = await open({ read: { parts: ['#app'] }, clickAway: '#yes', waitFor: '.price' });
    expect(answer).toMatchObject({ failure: null, page: { lines: ['Tea costs 4 TL'], isMissing: false }, address: '127.0.0.1' });
    expect(Buffer.from(answer.shot!, 'base64').subarray(0, 3).toString('hex')).toBe('ffd8ff');
    expect(asked).not.toContain('/big.png');
    const region = await open({ region: '#chart' });
    expect(region.print).toBe(Buffer.from(Array.from({ length: 48 * 48 }, () => [0, 170, 0]).flat()).toString('base64'));
    expect(asked).toContain('/big.png');
    expect((await open({ region: '#gone' })).page!.isMissing).toBe(true);
  }, 90_000);

  it('gives a small picture of what a visitor sees first, with its images', async () => {
    const asked: string[] = [];
    const { open } = await site((request, response) => { asked.push(request.url!); html('<title>x</title><style>body{margin:0;height:9000px;background:linear-gradient(#a00,#00a)}</style><img src="/big.png"><video src="/film.mp4" autoplay></video><script>fetch("/never")</script>')(request, response); });
    const answer = await open({ look: true });
    expect(answer).toMatchObject({ failure: null, status: 200, page: null, address: '127.0.0.1' });
    expect(isPicture(Buffer.from(answer.shot!, 'base64'))).toBe(true);
    expect(asked).toContain('/big.png');
    expect(asked).not.toContain('/film.mp4');
  }, 60_000);

  it('cannot reach a private address, in any way', async () => {
    const seen: string[] = [];
    const inside = await serve((request, response) => { seen.push(request.url!); response.setHeader('Access-Control-Allow-Origin', '*'); response.end('secret'); });
    const udp = createSocket('udp4').on('message', () => seen.push('udp'));
    await new Promise<void>((resolve) => { udp.bind(0, '127.0.0.1', resolve); });
    closing.push(() => udp.close());
    const targets = ['127.0.0.1', 'localhost', '[::1]', '[::ffff:127.0.0.1]', '2130706433', '0'].map((host) => `http://${host}:${inside}`);
    const { open } = await site((request, response) => {
      if (request.url === '/away') { response.writeHead(302, { Location: `http://127.0.0.1:${inside}/redirect` }).end(); return; }
      html(`<main id="out">Here is a page with some text</main><iframe src="${targets[0]}/frame"></iframe><link rel="preconnect" href="${targets[1]}"><script>
        const out = [];
        Promise.all([...${JSON.stringify(targets)}, '/away'].map((to) => fetch(to + (to === '/away' ? '' : '/fetch')).then((r) => r.text()).catch(() => 'no')).concat(new Promise((done) => {
          const socket = new WebSocket('ws://127.0.0.1:${inside}/socket'); socket.onerror = () => done('no'); socket.onopen = () => done('yes');
        }))).then((all) => { document.querySelector('#out').textContent = 'Answers: ' + all.join(' '); });
        try { const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }] }); peer.createDataChannel('x'); peer.createOffer().then((o) => peer.setLocalDescription(o)); } catch {}
        window.open('${targets[0]}/window'); navigator.sendBeacon('${targets[0]}/beacon');</script>`)(request, response);
    });
    const answer = await open({ read: { parts: ['#out'] } });
    expect(answer.page!.lines).toEqual([`Answers: ${'no '.repeat(8).trim()}`]);
    expect(await open({ url: `http://127.0.0.1:${inside}/` })).toMatchObject({ page: null, failure: { reason: 'ADDRESS_REFUSED' } });
    expect((await open({ url: 'file:///etc/passwd' })).failure!.reason).toBe('ADDRESS_REFUSED');
    expect(seen).toEqual([]);
  }, 90_000);

  it('that takes all memory, never ends or is a file costs only its own browser', async () => {
    const { open } = await site((request, response) => {
      if (request.url === '/memory') html('<p>eat</p><script>const all = []; setInterval(() => { for (let i = 0; i < 4; i++) all.push(new Uint8Array(20e6).fill(7)); }, 20);</script>')(request, response);
      else if (request.url === '/loop') html('<p>loop</p><script>for (;;);</script>')(request, response);
      else if (request.url === '/file') { response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment' }).end('PK'); }
      else html('<p>All is well on this page</p>')(request, response);
    });
    const at = async (place: string, means = {}) => { const { url } = await open(); return open({ url: url.replace(/\/$/, place) }, means); };
    expect(await at('/memory', { memoryMb: 450 })).toMatchObject({ page: null, failure: { reason: 'BAD_ANSWER', detail: 'The page needs more than 450 MB of memory' } });
    expect(await at('/loop', { seconds: 6 })).toMatchObject({ page: null, failure: { reason: 'TIMEOUT', detail: 'No end after 6 seconds' } });
    expect((await at('/file')).failure).toMatchObject({ reason: 'BAD_ANSWER', detail: 'This is a file, not a page' });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 1_500);
    const begin = Date.now();
    await open({ waitFor: '#never' }, {}, stop.signal);
    expect(Date.now() - begin).toBeLessThan(8_000);
    expect((await open()).page!.lines).toEqual(['All is well on this page']);
  }, 120_000);
});
