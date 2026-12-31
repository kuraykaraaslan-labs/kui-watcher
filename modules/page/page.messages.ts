import type { Message } from '@/modules/channel/channel.types';
import { REASONS } from '@/modules/watch/watch.messages';
import type { CheckReason } from '@/modules/watch/watch.types';
import type { PageSettings } from './page.types';

type Page = { siteName: string; watchName: string; url: string };
type Told = Page & { changeId: string; foundAt: Date; addedText: string; removedText: string; addedWords: number; removedWords: number; summary?: string | null };
const MOST_CHARS = 1_000;
const MOST_COLLECTED = 30;

const plainUrl = (url: string): string => url.split('?')[0]!;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).trimEnd()} ...` : text);
const marked = (title: string, sign: string, text: string): string => (text ? `${title}:\n${cut(text, MOST_CHARS).split('\n').map((line) => `${sign} ${line}`).join('\n')}` : '');
const wordsOf = ({ addedWords, removedWords }: Pick<Told, 'addedWords' | 'removedWords'>): string => [addedWords > 0 && `${addedWords} new`, removedWords > 0 && `${removedWords} gone`].filter(Boolean).join(', ') || 'small change';
const pageData = ({ siteName, watchName, url }: Page) => ({ site: siteName, watch: watchName, url: plainUrl(url) });
const changeData = (change: Told, link: string) => ({ ...pageData(change), foundAt: change.foundAt, added: change.addedText, removed: change.removedText, panel: link });
const text = (parts: string[]): string => `${parts.filter(Boolean).join('\n\n')}\n`;
const nameOf = ({ siteName, watchName }: Page): string => `${oneLine(siteName)}, ${oneLine(watchName)}`;

const PageMessages = {
  NOT_FOUND: 'This change no longer exists.',
  selector: (selector: string, problem: string): string => `"${selector.slice(0, 100)}" is not a selector: ${problem}`,
  ROBOTS: 'The robots.txt of the site asks programs not to open this address.',
  TOO_MANY_PATTERNS: 'There are 100 patterns already. Remove some in the settings of the watch first.',
  FETCHER_AWAY: 'The fetcher does not answer, so nothing can be looked at.',
  BROWSER_AWAY: 'There is no browser on this server, or it does not answer. docs/INSTALL.md tells how to add it.',
  NO_SHOT: 'There is no picture of it.',
  changed: (change: Told, { rule, ruleText }: Pick<PageSettings, 'rule' | 'ruleText'>, link: string): Message => {
    const what = change.summary ?? (rule === 'CONTAINS' ? `"${cut(ruleText, 60)}" appeared` : rule === 'GONE' ? `"${cut(ruleText, 60)}" is gone` : 'changed');
    return {
      kind: 'CHANGE', subject: `${nameOf(change)}: ${what}`,
      text: text([plainUrl(change.url), marked('New', '+', change.addedText), marked('Gone', '-', change.removedText), `In the panel: ${link}`]),
      data: { changes: [changeData(change, link)] },
    };
  },
  collected: (changes: Told[], linkOf: (changeId: string) => string, inbox: string): Message => {
    const pages = new Set(changes.map(nameOf)).size;
    const list = changes.slice(0, MOST_COLLECTED);
    return {
      kind: 'CHANGE', subject: `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} in ${pages} ${pages === 1 ? 'page' : 'pages'}`,
      text: text([...list.map((change) => `- ${nameOf(change)} (${change.summary ?? wordsOf(change)})\n  ${cut(oneLine(change.addedText || change.removedText), 300)}\n  ${linkOf(change.changeId)}`), ...(changes.length > list.length ? [`And ${changes.length - list.length} more.`] : []), `All changes: ${inbox}`]),
      data: { changes: list.map((change) => changeData(change, linkOf(change.changeId))) },
    };
  },
  unreadable: (page: Page, reason: CheckReason | null, detail: string | null, link: string): Message => ({
    kind: 'UNREADABLE', subject: `${nameOf(page)}: cannot be watched`,
    text: text([`${reason ? REASONS[reason] : 'Failed'}${detail ? `: ${oneLine(detail)}` : ''}`, plainUrl(page.url), 'Until this is better, changes on this page are not seen. It is tried again at the usual times, and you hear when it works.', `Watch: ${link}`]),
    data: { page: { ...pageData(page), reason, detail, panel: link } },
  }),
  readable: (page: Page, link: string): Message => ({
    kind: 'READABLE', subject: `${nameOf(page)}: watched again`, text: text([plainUrl(page.url), 'The page can be read again. What changed meanwhile comes as a change.', `Watch: ${link}`]), data: { page: { ...pageData(page), panel: link } },
  }),
} as const;

export default PageMessages;
