import { loadBuffer, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import type { PagePart, PageText, ReadOrder } from './fetcher.types';

/**
 * From HTML of strangers to lines of text. It runs in a thread of its own (./fetcher.read.thread), because a page can be made so
 * that this takes for ever or needs all the memory.
 */
const MAX_LINES = 20_000;
const MAX_CHARS = 1_000_000;
const NEVER_TEXT = 'script,style,noscript,template,svg,math,iframe,object,canvas,audio,video,select,datalist,[hidden],[aria-hidden="true"]';
const AROUND = 'nav,footer,[role="navigation"],[role="contentinfo"],[role="dialog"],[role="alertdialog"]';
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'caption', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'legend', 'li', 'main', 'nav', 'ol', 'option', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'tfoot', 'thead', 'tr', 'ul']);
const FEEDS = 'link[rel~="alternate"][type="application/rss+xml"],link[rel~="alternate"][type="application/atom+xml"],link[rel~="alternate"][type="application/feed+json"]';
const CAPTCHA = 'iframe[src*="captcha"],iframe[src*="challenges.cloudflare.com"],script[src*="captcha"],script[src*="challenges.cloudflare.com"],.g-recaptcha,.h-captcha,.cf-turnstile,#challenge-form';

// Letters that are not seen, among them those that turn the direction of a text around.
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
export const tidyLine = (text: string): string => text.normalize('NFC').replace(UNSEEN, '').replace(/\s+/g, ' ').trim();

/** Without recursion: a page can be nested a hundred thousand deep. */
function linesOf(roots: AnyNode[]): string[] {
  const lines: string[] = [];
  let line = '';
  let size = 0;
  const end = (): void => {
    const tidy = tidyLine(line).replace(/^(\| )+|( \|)+$/g, '');
    if (tidy && tidy !== '|') { lines.push(tidy); size += tidy.length; }
    line = '';
  };
  const stack: (AnyNode | string)[] = [...roots].reverse();
  while (stack.length > 0 && lines.length < MAX_LINES && size < MAX_CHARS) {
    const node = stack.pop()!;
    if (typeof node === 'string') {
      if (node === '\n') end(); else line += node;
    } else if (node.type === 'text') line += node.data;
    else if ('children' in node) {
      const name = (node as Element).name;
      if (BLOCKS.has(name)) { end(); stack.push('\n'); } else if (name === 'td' || name === 'th') stack.push(' | ');
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    }
  }
  end();
  return lines;
}

function select($: CheerioAPI, selectors: string[]): AnyNode[] {
  const found = new Set<AnyNode>();
  for (const selector of selectors) for (const node of $(selector).get()) found.add(node);
  // A part inside another chosen part would be there twice.
  return [...found].filter((node) => {
    for (let parent = node.parent; parent; parent = parent.parent) if (found.has(parent as AnyNode)) return false;
    return true;
  });
}

const OUTLINE_MS = 1_000;
const MOST_PARTS = 25;
const SAMPLE_CHARS = 160;
/** Names that a program made up are other ones after the next build of the page. */
const isLasting = (name: string): boolean => /^[A-Za-z][\w-]{1,60}$/.test(name) && !/\d{3}|[a-z]\d+[a-zA-Z]|__|[a-z][A-Z]{2}/.test(name);

/** Parts with a name of their own, the longest first. */
function outlineOf($: CheerioAPI): PagePart[] {
  const until = Date.now() + OUTLINE_MS;
  const found: PagePart[] = [];
  const seen = new Set<string>();
  for (const node of $('main,article,section,table,ul,ol,dl,h1,div,form,p,span').get().slice(0, 5_000)) {
    if (Date.now() > until) break;
    const id = $(node).attr('id') ?? '';
    const names = ($(node).attr('class') ?? '').split(/\s+/).filter(isLasting).slice(0, 4);
    const selector = [...(isLasting(id) ? [`#${id}`] : []), ...(['main', 'article', 'table', 'h1'].includes(node.name) ? [node.name] : []), ...names.map((name) => `${node.name}.${name}`)].find((candidate) => $(candidate).length === 1);
    if (!selector) continue;
    const text = linesOf([node]).join(' ');
    // A box around the same text says nothing new; the inner one comes later and has the better name.
    if (text.length < 3 || seen.has(text)) continue;
    seen.add(text);
    found.push({ selector, chars: text.length, sample: text.slice(0, SAMPLE_CHARS) });
  }
  return found.sort((a, b) => b.chars - a.chars).slice(0, MOST_PARTS);
}

export function readPage(body: Uint8Array, contentType: string, base: string, { parts, leaveOut, outline: wantsOutline }: ReadOrder): PageText {
  if (/^\s*text\/plain/i.test(contentType)) {
    const lines = new TextDecoder().decode(body).split('\n').map(tidyLine).filter(Boolean).slice(0, MAX_LINES);
    return { title: '', lines, isMissing: false, hasCaptcha: false, hasPassword: false, feeds: [], outline: [] };
  }
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1];
  const $ = loadBuffer(Buffer.from(body), { encoding: { transportLayerEncodingLabel: charset, defaultEncoding: 'utf-8' } });
  const title = tidyLine($('title').first().text()).slice(0, 300);
  const feeds = $(FEEDS).get().slice(0, 10).flatMap((node) => {
    const url = URL.parse($(node).attr('href') ?? '', base);
    return url && ['http:', 'https:'].includes(url.protocol) ? [{ url: url.href.slice(0, 2_000), title: tidyLine($(node).attr('title') ?? '').slice(0, 200) }] : [];
  });
  const hasCaptcha = $(CAPTCHA).length > 0;
  const hasPassword = $('input[type="password"]').length > 0;
  $(NEVER_TEXT).remove();
  $('[style]').filter((_, node) => /display\s*:\s*none|visibility\s*:\s*hidden/i.test($(node).attr('style') ?? '')).remove();
  const outline = wantsOutline ? outlineOf($) : [];
  for (const selector of leaveOut) $(selector).remove();
  if (parts.length > 0) {
    const roots = select($, parts);
    return { title, lines: linesOf(roots), isMissing: roots.length === 0, hasCaptcha, hasPassword, feeds, outline };
  }
  // What stands around the content is left out, unless there is nothing else.
  const everything = $('body').get();
  const all = linesOf(everything);
  $(AROUND).remove();
  const content = linesOf(everything);
  return { title, lines: content.length > 0 ? content : all, isMissing: false, hasCaptcha, hasPassword, feeds, outline };
}

/** Null, or why it is not a selector. */
export function selectorProblem(selector: string): string | null {
  try {
    loadBuffer(Buffer.from('<p></p>'))(selector);
    return null;
  } catch (error) {
    return (error as Error).message.slice(0, 200);
  }
}
