import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';

/** Is this address allowed by a robots.txt? The rules of RFC 9309: our own group before the one for all, and the longest rule wins. */
export const ROBOT_NAME = 'kui-watcher';

type Rule = { isAllowed: boolean; path: string };

function rulesFor(text: string): Rule[] {
  const groups: { names: string[]; rules: Rule[] }[] = [];
  let isNaming = false;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [, field, value] = /^\s*([A-Za-z-]+)\s*:\s*([^#]*)/.exec(line) ?? [];
    if (!field) continue;
    const name = field.toLowerCase();
    const content = value!.trim();
    if (name === 'user-agent') {
      if (!isNaming) groups.push({ names: [], rules: [] });
      groups.at(-1)!.names.push(content.toLowerCase());
      isNaming = true;
    } else if (name === 'allow' || name === 'disallow') {
      isNaming = false;
      // An empty "Disallow:" allows everything.
      if (content) groups.at(-1)?.rules.push({ isAllowed: name === 'allow', path: content });
    }
  }
  const of = (wanted: string) => groups.filter(({ names }) => names.includes(wanted));
  const own = of(ROBOT_NAME);
  return (own.length > 0 ? own : of('*')).flatMap(({ rules }) => rules);
}

/** With "*" for anything and "$" for the end. Without an expression, which such a file could make endless. */
function fits(path: string, pattern: string): boolean {
  const isWhole = pattern.endsWith('$');
  const [first = '', ...rest] = (isWhole ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(first)) return false;
  let at = first.length;
  for (const [index, part] of rest.entries()) {
    if (isWhole && index === rest.length - 1) return path.length - part.length >= at && path.endsWith(part);
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !isWhole || at === path.length;
}

export function isAllowed(robots: string, url: string): boolean {
  const { pathname, search } = new URL(url);
  let best: Rule | null = null;
  for (const rule of rulesFor(robots).slice(0, 5_000)) {
    if (!fits(pathname + search, rule.path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.isAllowed)) best = rule;
  }
  return best?.isAllowed ?? true;
}

const KEEP_MS = 86_400_000;
/** If the file could not be read, it is asked for again soon. */
const KEEP_UNKNOWN_MS = 600_000;
const MOST = 500;

/** Remembers the files for a day. One per process. */
export class Robots {
  private readonly known = new Map<string, { text: string; until: number }>();

  constructor(private readonly ask: (order: FetchOrder) => Promise<FetchAnswer>) {}

  async allows(url: string, now = Date.now()): Promise<boolean> {
    const { origin } = new URL(url);
    let entry = this.known.get(origin);
    if (!entry || entry.until <= now) {
      const { failure, status, text } = await this.ask({ url: `${origin}/robots.txt`, keepBytes: 500_000 });
      const isThere = !failure && status !== null && status >= 200 && status <= 299;
      // Without a file everything is allowed. If the server is broken, the page itself will show it.
      entry = { text: isThere ? text : '', until: now + (failure || (status ?? 500) >= 500 ? KEEP_UNKNOWN_MS : KEEP_MS) };
      if (this.known.size >= MOST) this.known.delete(this.known.keys().next().value!);
      this.known.set(origin, entry);
    }
    return isAllowed(entry.text, url);
  }
}
