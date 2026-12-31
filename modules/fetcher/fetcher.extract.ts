import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { load } from 'cheerio';
import { stepsOf } from './fetcher.path';
import { tidyLine } from './fetcher.read';
import type { Extract, ExtractOrder, FeedEntry } from './fetcher.types';

/** Exact facts out of the answers of strangers: entries of a feed, addresses of a sitemap, one value, a file. Runs in the thread of ./fetcher.reader. */
const MOST_ENTRIES = 1_000;
const MOST_ADDRESSES = 50_000;
/** Of all addresses together: short ones in the file can become long ones here. */
const MOST_LETTERS = 10_000_000;
const MOST_UNPACKED = 20 * 1024 * 1024;
const MOST_LINES = 20_000;
const MOST_PAGES = 300;

export class ExtractError extends Error {}

/** XML names its letters in its first line, if they are not UTF-8. */
function xmlText(body: Uint8Array, contentType: string): string {
  const start = Buffer.from(body.subarray(0, 200)).toString('latin1');
  const charset = /^\s*<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/i.exec(start)?.[1] ?? /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(body); } catch { return new TextDecoder().decode(body); }
}
/** Titles and summaries are often HTML inside of XML. */
const plain = (text: string, most: number): string => tidyLine(/[<&]/.test(text) ? load(text).text() : text).slice(0, most);
const absolute = (address: string, base: string): string => {
  const url = URL.parse(address.trim(), base);
  return address.trim() && url && ['http:', 'https:'].includes(url.protocol) ? url.href.slice(0, 2_000) : '';
};

function jsonFeed(text: string, base: string): { title: string; entries: FeedEntry[] } | null {
  try {
    const feed = JSON.parse(text) as { version?: unknown; title?: unknown; items?: { id?: unknown; url?: unknown; title?: unknown; summary?: unknown; content_text?: unknown; content_html?: unknown }[] };
    if (typeof feed.version !== 'string' || !feed.version.includes('jsonfeed.org') || !Array.isArray(feed.items)) return null;
    const entries = feed.items.slice(0, MOST_ENTRIES).map(({ id, url, title, summary, content_text: content, content_html: html }) => ({ id: String(id ?? '').slice(0, 1_000), url: absolute(String(url ?? ''), base), title: plain(String(title ?? ''), 300), text: plain(String(summary ?? content ?? html ?? ''), 1_000) }));
    return { title: plain(String(feed.title ?? ''), 300), entries };
  } catch {
    return null;
  }
}

function feedOf(body: Uint8Array, contentType: string, base: string): Extract {
  const text = xmlText(body, contentType);
  const json = /^\s*\{/.test(text) ? jsonFeed(text, base) : null;
  if (json) return { kind: 'FEED', ...json };
  const $ = load(text, { xml: true });
  if ($('rss, feed, rdf\\:RDF').length === 0) throw new ExtractError('This is not a feed (RSS, Atom or JSON Feed)');
  const entries = $('item, entry').get().slice(0, MOST_ENTRIES).map((node): FeedEntry => {
    const field = (name: string): string => $(node).children(name).first().text();
    const links = $(node).children('link');
    const link = links.filter((_, one) => ['alternate', undefined].includes($(one).attr('rel'))).first().attr('href') ?? links.first().attr('href') ?? links.first().text();
    const guid = $(node).children('guid').first();
    return {
      id: (field('id') || guid.text()).trim().slice(0, 1_000), url: absolute(link || (guid.attr('isPermaLink') !== 'false' && /^https?:/.test(guid.text().trim()) ? guid.text() : ''), base),
      title: plain(field('title'), 300), text: plain(field('description') || field('summary') || field('content') || field('content\\:encoded'), 1_000),
    };
  });
  return { kind: 'FEED', title: plain($('channel > title, feed > title').first().text(), 300), entries };
}

function sitemapOf(body: Uint8Array, contentType: string, base: string): Extract {
  // The file itself may be packed, which is something else than a packed answer.
  let file = body;
  if (body[0] === 0x1f && body[1] === 0x8b) {
    try { file = gunzipSync(body, { maxOutputLength: MOST_UNPACKED }); } catch { throw new ExtractError('The sitemap could not be unpacked, or is larger than 20 MB'); }
  }
  const text = xmlText(file, contentType);
  const $ = load(text, { xml: true });
  const locations = (of: string): string[] => {
    const found = new Set<string>();
    let letters = 0;
    for (const node of $(of).get().slice(0, MOST_ADDRESSES)) {
      const address = absolute($(node).children('loc').first().text(), base);
      if (!address || found.has(address)) continue;
      letters += address.length;
      if (letters > MOST_LETTERS) throw new ExtractError('The addresses in the sitemap are too long');
      found.add(address);
    }
    return [...found];
  };
  if ($('sitemapindex').length > 0) return { kind: 'SITEMAP', urls: [], maps: locations('sitemapindex > sitemap') };
  if ($('urlset').length > 0) return { kind: 'SITEMAP', urls: locations('urlset > url'), maps: [] };
  throw new ExtractError('This is not a sitemap');
}

function valueOf(body: Uint8Array, path: string): Extract {
  let place: unknown;
  try { place = JSON.parse(new TextDecoder().decode(body)); } catch { throw new ExtractError('This is not JSON'); }
  for (const step of stepsOf(path) ?? []) {
    if (typeof place !== 'object' || place === null || !Object.hasOwn(place, step)) return { kind: 'VALUE', value: null, isNumber: false };
    place = (place as Record<string, unknown>)[step];
  }
  return place === undefined || place === null ? { kind: 'VALUE', value: null, isNumber: false } : { kind: 'VALUE', value: (typeof place === 'object' ? JSON.stringify(place) : String(place)).slice(0, 5_000), isNumber: typeof place === 'number' };
}

export const isPdf = (body: Uint8Array): boolean => Buffer.from(body.subarray(0, 5)).toString('latin1') === '%PDF-';
export const loadPdf = () => import('pdfjs-dist/legacy/build/pdf.mjs');

async function pdfLines(body: Uint8Array): Promise<string[]> {
  const { getDocument, VerbosityLevel } = await loadPdf();
  // A copy, because the library takes the memory for itself.
  const task = getDocument({ data: new Uint8Array(body), verbosity: VerbosityLevel.ERRORS, useSystemFonts: false, disableFontFace: true, isEvalSupported: false } as Parameters<typeof getDocument>[0]);
  try {
    const file = await task.promise;
    const lines: string[] = [];
    for (let number = 1; number <= Math.min(file.numPages, MOST_PAGES) && lines.length < MOST_LINES; number++) {
      const { items } = await (await file.getPage(number)).getTextContent();
      let line = '';
      for (const item of items) if ('str' in item) { line += item.str; if (item.hasEOL) { lines.push(tidyLine(line)); line = ''; } }
      lines.push(tidyLine(line));
    }
    return lines.filter(Boolean);
  } finally {
    await task.destroy();
  }
}

async function fileOf(body: Uint8Array, contentType: string): Promise<Extract> {
  const facts = { kind: 'FILE' as const, sha256: createHash('sha256').update(body).digest('hex'), size: body.length };
  if (isPdf(body)) return { ...facts, lines: await pdfLines(body).catch(() => null) };
  const isText = /^\s*(text\/|application\/(json|xml|csv|x-yaml))/i.test(contentType) && !body.subarray(0, 8_000).includes(0);
  return { ...facts, lines: isText ? new TextDecoder().decode(body).split('\n').map(tidyLine).filter(Boolean).slice(0, MOST_LINES) : null };
}

export async function extract(body: Uint8Array, contentType: string, base: string, order: ExtractOrder): Promise<Extract> {
  switch (order.kind) {
    case 'FEED': return feedOf(body, contentType, base);
    case 'SITEMAP': return sitemapOf(body, contentType, base);
    case 'VALUE': return valueOf(body, order.path);
    case 'FILE': return fileOf(body, contentType);
  }
}
