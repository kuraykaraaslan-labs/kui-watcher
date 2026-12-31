import 'server-only';
import type { EntityManager } from 'typeorm';
import { storable } from '@/libs/storable';
import { MAX_FILE_BYTES, type FetchAnswer, type FetchOrder } from '@/modules/fetcher/fetcher.types';
import { PageSnapshot } from '@/modules/page/entities/PageSnapshot';
import { excerptOf, failed, FINE, hashOf, judgePage, refusalOf } from '@/modules/page/page.decide';
import { CONFIRM_SECONDS, keepSnapshot, packed, report, snapshotLines, tidySnapshots, type Outcome } from '@/modules/page/page.keeper';
import { PageMemorySchema, type PageMemory } from '@/modules/page/page.types';
import { Watch } from '@/modules/watch/entities/Watch';
import type { Verdict } from '@/modules/watch/watch.decide';
import { isNewer, isVersionWanted, judgeValue, keysOf, newEntries, numberIn, passes } from './source.decide';
import type { Alarm, SourceKind, SourceSettings } from './source.types';

type Ask = (order: FetchOrder) => Promise<FetchAnswer>;
type Entry = { id: string; url: string; title: string; text: string };
/** What stands there now, before it is compared with anything. */
export type Seen =
  | { kind: 'ENTRIES'; title: string; entries: Entry[] }
  | { kind: 'URLS'; urls: string[] }
  | { kind: 'VALUE'; text: string; number: number | null }
  | { kind: 'FILE'; sha256: string; size: number; lines: string[] | null };
export type Look = { answer: FetchAnswer; verdict: Verdict; seen: Seen | null };

const MOST_MAPS = 100;
/** Of all of them together, because all are kept and compared at once. */
const MOST_ADDRESSES = 100_000;
const MOST_LETTERS = 10_000_000;
/** All the sitemaps of a site together. */
export const MAPS_MS = 90_000;
const MOST_KEYS = 10_000;
const LISTED = 30;
const NO_RULE = { rule: 'ANY', ruleText: '' } as const;

/** Projects are named as people write them; this is where their versions stand. */
export function addressOf({ registry, project }: Pick<SourceSettings, 'registry' | 'project'>): string {
  if (registry === 'NPM') return `https://registry.npmjs.org/-/package/${project.replace('/', '%2f')}/dist-tags`;
  return `https://github.com/${project}/${registry === 'GITHUB' ? 'releases' : 'tags'}.atom`;
}
/** The version of an entry of GitHub stands at the end of its address; the title is free text. */
const versionOf = ({ url, title }: Entry): string => { try { return decodeURIComponent(url.split('/').at(-1)!) || title; } catch { return title; } };

/** With and without "www", and everything below: a list may not send us to other people. */
function isItsOwn(map: string, index: string): boolean {
  const [host, own] = [new URL(map).hostname, new URL(index).hostname.replace(/^www\./, '')];
  return host === own || host.endsWith(`.${own}`);
}

/** Asks, and says what stands there. `mayOpen`: whether the robots.txt allows one more address.
 * The same for a check and for the preview. */
export async function lookAt(kind: SourceKind, url: string, settings: SourceSettings, marks: Pick<PageMemory, 'etag' | 'lastModified'> | null, ask: Ask, mayOpen: (url: string) => Promise<boolean> = async () => true): Promise<Look> {
  const headers = { ...(marks?.etag ? { 'If-None-Match': marks.etag } : {}), ...(marks?.lastModified ? { 'If-Modified-Since': marks.lastModified } : {}) };
  const { path, selector, decimal, registry, project } = settings;
  if (kind === 'VALUE' && !path) {
    const parts = [selector];
    const answer = await ask({ url, headers, read: { parts, leaveOut: [] } });
    const verdict = judgePage(answer, { parts }, null);
    const text = (answer.page?.lines ?? []).join(' ').slice(0, 1_000);
    return { answer, verdict, seen: verdict.result === 'OK' && answer.page ? { kind: 'VALUE', text, number: numberIn(text, decimal) } : null };
  }
  const isNpm = kind === 'RELEASE' && registry === 'NPM';
  const order: FetchOrder = { url, headers, extract: kind === 'VALUE' ? { kind, path } : isNpm ? { kind: 'VALUE', path: 'latest' } : { kind: kind === 'RELEASE' ? 'FEED' : kind }, ...(kind === 'FILE' || kind === 'SITEMAP' ? { maxBytes: MAX_FILE_BYTES } : {}) };
  const answer = await ask(order);
  const refusal = refusalOf(answer);
  if (refusal) return { answer, verdict: refusal, seen: null };
  if (answer.status === 304) return { answer, verdict: FINE, seen: null };
  const found = answer.extract;
  if (!found) return { answer, verdict: failed('NOT_A_PAGE', answer.extractProblem ?? 'Nothing could be read there'), seen: null };
  const fine = (seen: Seen): Look => ({ answer, verdict: FINE, seen });
  switch (found.kind) {
    case 'FEED': return fine({ kind: 'ENTRIES', title: found.title, entries: found.entries });
    case 'FILE': return fine(found);
    case 'VALUE': {
      if (found.value === null) return { answer, verdict: failed('PART_MISSING', `There is nothing at ${isNpm ? 'latest' : path}`), seen: null };
      if (isNpm) return fine({ kind: 'ENTRIES', title: project, entries: [{ id: found.value, title: `${project} ${found.value}`, url: `https://www.npmjs.com/package/${project}/v/${found.value}`, text: '' }] });
      return fine({ kind: 'VALUE', text: found.value, number: found.isNumber ? storable(Number(found.value)) : numberIn(found.value, decimal) });
    }
    case 'SITEMAP': {
      const urls = new Set(found.urls);
      const until = Date.now() + MAPS_MS;
      // Half of a list would look as if the other half had gone, so all of them are needed.
      if (found.maps.length > MOST_MAPS) return { answer, verdict: failed('NOT_A_PAGE', `It lists more than ${MOST_MAPS} other sitemaps. Watch the one that matters`), seen: null };
      let letters = found.urls.join('').length;
      for (const map of found.maps) {
        if (Date.now() > until) return { answer, verdict: failed('TIMEOUT', `Its ${found.maps.length} sitemaps took more than ${MAPS_MS / 1000} seconds`), seen: null };
        if (!isItsOwn(map, answer.url)) return { answer, verdict: failed('NOT_A_PAGE', `It lists a sitemap of another site: ${map}. Watch that one by itself`.slice(0, 500)), seen: null };
        if (!await mayOpen(map)) return { answer, verdict: failed('ROBOTS', `The robots.txt does not allow ${map}`.slice(0, 500)), seen: null };
        const part = await ask({ ...order, headers: {}, url: map });
        const problem = refusalOf(part);
        if (problem) return { answer: part, verdict: { ...problem, detail: `${map}: ${problem.detail}`.slice(0, 500) }, seen: null };
        if (part.extract?.kind !== 'SITEMAP') return { answer: part, verdict: failed('NOT_A_PAGE', `${map}: ${part.extractProblem ?? 'not a sitemap'}`.slice(0, 500)), seen: null };
        for (const one of part.extract.urls) if (!urls.has(one)) { urls.add(one); letters += one.length; }
        if (urls.size > MOST_ADDRESSES || letters > MOST_LETTERS) return { answer, verdict: failed('NOT_A_PAGE', `Together its sitemaps list more than ${MOST_ADDRESSES} addresses, or very long ones. Watch the one that matters`), seen: null };
      }
      return fine({ kind: 'URLS', urls: [...urls].sort() });
    }
  }
}

const count = (number: number, one: string, many = `${one}s`): string => `${number} ${number === 1 ? one : many}`;
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).trimEnd()} ...` : text);
const listed = (lines: string[]): string => cut([...lines.slice(0, LISTED), ...(lines.length > LISTED ? [`and ${lines.length - LISTED} more`] : [])].join('\n'), 4_000);
const sizeOf = (bytes: number): string => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const pathOf = (url: string): string => { const { pathname, search } = new URL(url); return pathname + search; };
const CROSSED: Record<Alarm, (now: string, before: string, limit: number | null) => string> = {
  ANY: (now, before) => `${now} instead of ${before}`, PERCENT: (now, before) => `${now} instead of ${before}`, BELOW: (now, _, limit) => `${now}, below ${limit}`, ABOVE: (now, _, limit) => `${now}, above ${limit}`,
};

/** What a look means, compared with what is known. The first one is the beginning and says nothing. */
export async function digestSource(watch: Watch, { answer, verdict, seen }: Look, now: Date): Promise<Outcome> {
  const { watchId } = watch;
  const settings = watch.source!;
  const memory = PageMemorySchema.parse(watch.pageMemory ?? {});
  const quiet = { verdict, againSeconds: null };
  if (!seen) return { ...quiet, apply: async () => undefined };
  const marks = { etag: answer.headers.etag ?? null, lastModified: answer.headers['last-modified'] ?? null };
  const remember = (manager: EntityManager, change: Partial<PageMemory>) => manager.update(Watch, { watchId }, { pageMemory: { ...memory, pending: null, ...change } });
  const tell = (manager: EntityManager, summary: string, added: string[], removed: string[] = [], ids: { beforeId?: string | null; afterId?: string | null } = {}) =>
    report(manager, watch, { summary: cut(summary, 200), addedText: listed(added), removedText: listed(removed), addedWords: added.length, removedWords: removed.length, ...ids }, settings.tell, NO_RULE, now);
  /** The old base goes, unless a change shows it. */
  const rebase = async (manager: EntityManager, text: Buffer): Promise<string> => { if (memory.baseId) await manager.delete(PageSnapshot, { snapshotId: memory.baseId }); return keepSnapshot(manager, watchId, text, now); };
  /** Asks once more before something is believed that a server in trouble could also say. */
  const doubt = (pending: string): Outcome => ({ verdict, againSeconds: CONFIRM_SECONDS, apply: async (manager) => { await remember(manager, { pending }); } });

  switch (seen.kind) {
    case 'ENTRIES': {
      const known = await snapshotLines(memory.baseId);
      const fresh = newEntries(new Set(known ?? []), seen.entries);
      if (known && fresh.length === 0) return { ...quiet, apply: async (manager) => { await remember(manager, marks); } };
      const isRelease = watch.watchKind === 'RELEASE';
      let newest = memory.text;
      const wanted: Entry[] = [];
      // The oldest first, as they came out.
      for (const entry of [...fresh].reverse()) {
        const version = isRelease ? versionOf(entry) : '';
        if (isRelease ? isVersionWanted(newest, version, settings) : passes(`${entry.title}\n${entry.text}`, settings)) wanted.unshift(entry);
        if (isRelease && isNewer(newest, version)) newest = version;
      }
      const text = await packed([...new Set([...seen.entries.flatMap(keysOf), ...(known ?? [])])].slice(0, MOST_KEYS));
      return {
        ...quiet, apply: async (manager) => {
          await remember(manager, { ...marks, text: newest, baseId: await rebase(manager, text) });
          if (known && wanted.length > 0) await tell(manager, wanted.length === 1 ? `new: ${wanted[0]!.title || wanted[0]!.url}` : count(wanted.length, isRelease ? 'new version' : 'new entry', isRelease ? undefined : 'new entries'), wanted.map(({ title, url: address }) => [title, address].filter(Boolean).join(' - ')));
        },
      };
    }
    case 'URLS': {
      const before = await snapshotLines(memory.baseId);
      const hash = hashOf(seen.urls);
      if (before && hash === memory.settledHash) return { ...quiet, apply: async (manager) => { await remember(manager, {}); } };
      if (before && memory.pending !== hash) return doubt(hash);
      const [old, present] = [new Set((before ?? []).filter(Boolean)), new Set(seen.urls)];
      const filtered = (url: string): boolean => passes(pathOf(url), settings);
      const added = seen.urls.filter((url) => !old.has(url) && filtered(url));
      const removed = [...old].filter((url) => !present.has(url) && filtered(url));
      const text = await packed(seen.urls);
      return {
        ...quiet, apply: async (manager) => {
          await remember(manager, { settledHash: hash, baseId: await rebase(manager, text) });
          if (before && added.length + removed.length > 0) await tell(manager, [added.length > 0 && count(added.length, 'new page'), removed.length > 0 && `${count(removed.length, 'page')} gone`].filter(Boolean).join(', '), added, removed);
        },
      };
    }
    case 'VALUE': {
      const { text, number } = seen;
      const isFirst = memory.text === null;
      const known = { text: memory.text ?? text, number: memory.number ?? number, isOver: memory.isOver };
      const { isTold, isOver } = judgeValue(known, seen, settings);
      if (settings.alarm !== 'ANY' && number === null) return { verdict: failed('NOT_A_PAGE', `There is no number in "${text.slice(0, 100)}"`), againSeconds: null, apply: async () => undefined };
      // A second look must find the same; of a course that never rests, it must at least be told again.
      if (isTold && memory.pending === null) return doubt('value');
      return {
        ...quiet, apply: async (manager) => {
          // For a change in percent the value that was told last stays the measure.
          const isMeasure = isFirst || isTold || settings.alarm !== 'PERCENT';
          await remember(manager, { ...marks, isOver, ...(isMeasure ? { text, number } : {}) });
          if (number !== null) await manager.query(`INSERT INTO "watch_value" ("watchId", "at", "value") SELECT $1::uuid, $2::timestamptz, $3::float8 WHERE $3::float8 IS DISTINCT FROM (SELECT "value" FROM "watch_value" WHERE "watchId" = $1 ORDER BY "at" DESC LIMIT 1)`, [watchId, now, number]);
          if (isTold) await tell(manager, CROSSED[settings.alarm](cut(text, 80), cut(known.text, 80), settings.limit), [text], [known.text]);
        },
      };
    }
    case 'FILE': {
      const { sha256, size, lines } = seen;
      if (sha256 === memory.settledHash) return { ...quiet, apply: async (manager) => { await remember(manager, marks); } };
      const isFirst = memory.settledHash === null;
      if (!isFirst && memory.pending !== sha256) return doubt(sha256);
      const before = lines ? await snapshotLines(memory.baseId) : null;
      const difference = before && lines ? excerptOf(before, lines) : null;
      const text = lines && await packed(lines);
      return {
        ...quiet, apply: async (manager) => {
          const afterId = text ? await keepSnapshot(manager, watchId, text, now) : null;
          await remember(manager, { ...marks, settledHash: sha256, number: size, baseId: afterId });
          if (!isFirst) {
            const summary = `new version, ${sizeOf(size)}${memory.number === null || sizeOf(memory.number) === sizeOf(size) ? '' : ` instead of ${sizeOf(memory.number)}`}`;
            if (difference) await report(manager, watch, { summary, addedText: difference.addedText, removedText: difference.removedText, addedWords: difference.comparison.addedWords, removedWords: difference.comparison.removedWords, beforeId: memory.baseId, afterId }, settings.tell, NO_RULE, now);
            else await tell(manager, summary, []);
          }
          if (afterId) await tidySnapshots(manager, watchId, afterId);
        },
      };
    }
  }
}
