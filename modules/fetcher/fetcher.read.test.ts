// @vitest-environment node
import { expect, it } from 'vitest';
import { readPage, selectorProblem } from './fetcher.read';
import { readInThread } from './fetcher.reader';

const read = (html: string | Buffer, order: { parts?: string[]; leaveOut?: string[] } = {}, contentType = 'text/html; charset=utf-8') => readPage(Buffer.from(html as string), contentType, 'https://example.com/a/', { parts: [], leaveOut: [], outline: true, ...order });

it('reads what a person would read, line by line', () => {
  const page = read(`<title> Prices &amp; more </title><link rel="alternate" type="application/rss+xml" title="News" href="../feed.xml">
    <nav><a>Home</a></nav><h1>Price <b>list</b></h1><p>One<br>two</p><div>a<div>b</div>c</div>
    <table><tr><th>Name</th><td>Tea</td></tr><tr><td>Price</td><td>4,50</td></tr></table>
    <script>alert(1)</script><p hidden>x</p><p style="display: none">y</p><p>\u202eab\u200bc</p><footer>2027</footer>`);
  expect(page).toMatchObject({ title: 'Prices & more', feeds: [{ url: 'https://example.com/feed.xml', title: 'News' }], isMissing: false, hasCaptcha: false });
  expect(page.lines).toEqual(['Price list', 'One', 'two', 'a', 'b', 'c', 'Name | Tea', 'Price | 4,50', 'abc']);
});

it('reads chosen parts, each once, and says when they are gone', () => {
  const html = '<main><ul class="news"><li>One<i>!</i></li><li class="ad">Buy</li></ul></main><nav>Menu</nav>';
  expect(read(html, { parts: ['.news', 'li'], leaveOut: ['.ad'] }).lines).toEqual(['One!']);
  expect(read(html, { parts: ['nav'] }).lines).toEqual(['Menu']);
  expect(read(html, { parts: ['.gone'] })).toMatchObject({ lines: [], isMissing: true });
  expect(read('<nav>Only a menu</nav>').lines).toEqual(['Only a menu']);
  const boxes = read('<div id="shop"><div class="offer sc-a1b2c3"><p class="price">Tea 4 TL</p></div></div><p class="same">x y z</p><p class="same">x y z</p>').outline;
  expect(boxes).toEqual([{ selector: '#shop', chars: 8, sample: 'Tea 4 TL' }]);
  expect([selectorProblem('main > .a:not(.b)'), selectorProblem('a[')]).toEqual([null, expect.any(String)]);
});

it('knows other encodings, plain text, and what stands in the way', () => {
  expect(read(Buffer.from([0x3c, 0x70, 0x3e, 0xfe, 0xfd]), {}, 'text/html; charset=iso-8859-9').lines).toEqual(['şı']);
  expect(read(Buffer.concat([Buffer.from('<meta charset="windows-1254"><p>'), Buffer.from([0xf0])]), {}, 'text/html').lines).toEqual(['ğ']);
  expect(read('a\r\n\r\n b ', {}, 'text/plain').lines).toEqual(['a', 'b']);
  expect(read('<form><input type="password"></form><div class="cf-turnstile"></div>')).toMatchObject({ hasCaptcha: true, hasPassword: true });
});

it('a page that was made to do harm ends in time, and the next one is read', async () => {
  const job = (html: string) => readInThread({ body: Buffer.from(html), contentType: 'text/html', base: 'https://example.com/', order: { parts: [], leaveOut: [], outline: false } });
  // The start of the reader is not the page's fault.
  await job('<p>first</p>');
  const begin = Date.now();
  const deep = await job('<div>'.repeat(200_000) + 'bottom').then(({ lines }) => lines.length, (error: Error) => error.message);
  expect(['number', 'string']).toContain(typeof deep);
  expect(Date.now() - begin).toBeLessThan(12_000);
  expect((await job('<p>well</p>')).lines).toEqual(['well']);
}, 60_000);
