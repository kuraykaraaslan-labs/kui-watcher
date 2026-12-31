// @vitest-environment node
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { extract } from './fetcher.extract';
import { stepsOf } from './fetcher.path';
import { extractInThread } from './fetcher.reader';

const from = (text: string | Buffer, order: Parameters<typeof extract>[3], type = '') => extract(Buffer.from(text as string), type, 'https://example.com/a/', order);
const FEED = { kind: 'FEED' } as const;

it('reads RSS, Atom, RDF and JSON Feed', async () => {
  expect(await from(`<?xml version="1.0"?><rss version="2.0"><channel><title>News &amp; more</title><item><title><![CDATA[<b>One</b> &amp; two]]></title><link>/one</link><guid isPermaLink="false">x1</guid><description>&lt;p&gt;Long text&lt;/p&gt;</description></item><item><title>Two</title><guid>https://example.com/two</guid></item></channel></rss>`, FEED))
    .toEqual({ kind: 'FEED', title: 'News & more', entries: [{ id: 'x1', url: 'https://example.com/one', title: 'One & two', text: 'Long text' }, { id: 'https://example.com/two', url: 'https://example.com/two', title: 'Two', text: '' }] });
  expect(await from('<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><entry><id>tag:1</id><title type="html">v1.2</title><link rel="self" href="/self"/><link rel="alternate" href="/v1"/><content>c</content></entry></feed>', FEED)).toMatchObject({ entries: [{ id: 'tag:1', url: 'https://example.com/v1', title: 'v1.2', text: 'c' }] });
  expect(await from('<rdf:RDF><channel><title>R</title></channel><item><title>x</title><link>https://example.com/x</link></item></rdf:RDF>', FEED)).toMatchObject({ title: 'R', entries: [{ url: 'https://example.com/x' }] });
  expect(await from('{"version":"https://jsonfeed.org/version/1.1","title":"J","items":[{"id":7,"url":"/j","title":"Seven"}]}', FEED)).toMatchObject({ title: 'J', entries: [{ id: '7', url: 'https://example.com/j', title: 'Seven' }] });
  expect(await from(Buffer.concat([Buffer.from('<?xml version="1.0" encoding="iso-8859-9"?><rss><channel><title>'), Buffer.from([0xfe]), Buffer.from('</title></channel></rss>')]), FEED)).toMatchObject({ title: 'ş', entries: [] });
  await expect(from('<html><p>x</p></html>', FEED)).rejects.toThrow('not a feed');
});

it('reads sitemaps, packed ones and lists of others', async () => {
  const map = '<urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc></url><url><loc> /b </loc></url><url><loc>/b</loc></url></urlset>';
  expect(await from(gzipSync(map), { kind: 'SITEMAP' })).toEqual({ kind: 'SITEMAP', urls: ['https://example.com/a?x=1&y=2', 'https://example.com/b'], maps: [] });
  expect(await from('<sitemapindex><sitemap><loc>https://example.com/1.xml</loc></sitemap></sitemapindex>', { kind: 'SITEMAP' })).toMatchObject({ urls: [], maps: ['https://example.com/1.xml'] });
  await expect(from(gzipSync(Buffer.alloc(30 * 1024 * 1024)), { kind: 'SITEMAP' })).rejects.toThrow('larger than 20 MB');
});

it('finds a value in JSON', async () => {
  expect([stepsOf('data.items[0].price'), stepsOf('$["a b"].c'), stepsOf('$'), stepsOf('a..b'), stepsOf('a[x]')]).toEqual([['data', 'items', '0', 'price'], ['a b', 'c'], [], null, null]);
  const json = '{"data":{"items":[{"price":1299.9}],"name":"Tea"}}';
  const value = async (path: string) => { const found = await from(json, { kind: 'VALUE', path }); return found.kind === 'VALUE' && [found.value, found.isNumber]; };
  expect([await value('data.items[0].price'), await value('data.name'), await value('data.items[3].price'), await value('data.constructor'), await value('data.items[0]')]).toEqual([['1299.9', true], ['Tea', false], [null, false], [null, false], ['{"price":1299.9}', false]]);
  await expect(from('<p>', { kind: 'VALUE', path: 'a' })).rejects.toThrow('not JSON');
});

it('knows a file by its content, and reads the text of a PDF', async () => {
  const stream = 'BT /F1 12 Tf 72 700 Td (Tea costs 4 TL) Tj 0 -20 Td (Coffee costs 9 TL) Tj ET';
  const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>`;
  const body = Buffer.from(pdf);
  const found = await extractInThread({ body, contentType: 'application/pdf', base: 'https://example.com/' }, { kind: 'FILE' });
  expect(found).toMatchObject({ kind: 'FILE', size: body.length, sha256: expect.stringMatching(/^[0-9a-f]{64}$/), lines: ['Tea costs 4 TL', 'Coffee costs 9 TL'] });
  expect(await extractInThread({ body: Buffer.from('%PDF-1.4 broken'), contentType: '', base: '' }, { kind: 'FILE' })).toMatchObject({ lines: null });
  expect(await from('a\n\nb', { kind: 'FILE' }, 'text/csv')).toMatchObject({ lines: ['a', 'b'] });
  expect(await from(Buffer.from([1, 0, 2]), { kind: 'FILE' }, 'application/zip')).toMatchObject({ size: 3, lines: null });
}, 20_000);
