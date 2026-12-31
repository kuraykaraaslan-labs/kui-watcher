import type { Difference, Lines, LoginEvent } from './host.types';

const patternOf = (text: string): RegExp => new RegExp(`^${text.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
/** A pattern fits the name of a line, or the name and what it is. */
function isLeftOut(patterns: RegExp[], name: string, value: string): boolean {
  return patterns.some((pattern) => pattern.test(name) || pattern.test(`${name} ${value}`));
}

export function differenceOf(before: Lines, now: Lines, ignored: string[] = []): Difference {
  const patterns = ignored.map(patternOf);
  const found: Difference = { added: {}, removed: {}, changed: {} };
  for (const [name, value] of Object.entries(now)) {
    if (isLeftOut(patterns, name, value)) continue;
    if (!Object.hasOwn(before, name)) found.added[name] = value;
    else if (before[name] !== value) found.changed[name] = [before[name]!, value];
  }
  for (const [name, value] of Object.entries(before)) if (!Object.hasOwn(now, name) && !isLeftOut(patterns, name, value)) found.removed[name] = value;
  return found;
}
export const isSame = ({ added, removed, changed }: Difference): boolean => [added, removed, changed].every((part) => Object.keys(part).length === 0);
/** One word for each difference, to know whether it was told already. */
export const idsOf = ({ added, removed, changed }: Difference): string[] => [...Object.keys(added).map((name) => `+${name}`), ...Object.keys(removed).map((name) => `-${name}`), ...Object.entries(changed).map(([name, [, value]]) => `~${name} ${value}`)];

/** What of a login can be new. The network counts for the server and not for each account, or a journey would be many messages. */
export function linesOfLogin({ kind, account, how, key, network }: LoginEvent): Lines {
  if (kind === 'ROOT') return { [`${account} as root`]: how };
  return { [`Account ${account}`]: '', ...(key ? { [`${key} for ${account}`]: 'key' } : { [`${account} by ${how}`]: '' }), [`From ${network}`]: '' };
}
export function textOfLogin({ kind, account, how, key, network }: LoginEvent): string {
  return kind === 'ROOT' ? `${account} used the rights of root (${how})` : `${account} came in from ${network}, by ${how}${key && ` ${shortKey(key)}`}`;
}
/** Enough to find it in a list, and one line in a message. */
const shortKey = (text: string): string => text.replace(/(SHA256:[\w+/]{10})[\w+/]+/, '$1…');

const GUARD = /^(Incoming (IPv[46]) is filtered|ufw)$/;
const many = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
const withValue = (name: string, value: string): string => (value ? `${name} (${value})` : name);

/**
 * What to say about it. `bads` are an incident, `warnings` one message. `isUrgent`: nothing to wait for.
 * This goes into mails, so of rules it is only how many, and of ports no address; all of it stands in the panel.
 */
export function wordsFor(topic: string, difference: Difference): { bads: string[]; warnings: string[]; isUrgent: boolean } {
  const { added, removed, changed } = difference;
  if (topic === 'FIREWALL' || topic === 'CLOUD') {
    const guards = Object.entries(changed).filter(([name]) => GUARD.test(name));
    const gone = guards.filter(([, [, after]]) => after === 'no' || after === 'off').map(([name]) => (name === 'ufw' ? 'ufw is switched off' : `Incoming ${GUARD.exec(name)![2]} is not filtered any more`));
    const back = guards.length - gone.length;
    const [news, less, other] = [Object.keys(added).length, Object.keys(removed).length, Object.keys(changed).length - guards.length];
    return { bads: [...gone, ...(news ? [many(news, 'new rule')] : []), ...(less ? [`${many(less, 'rule')} gone`] : []), ...(other ? [`${many(other, 'rule')} changed`] : [])], warnings: back > 0 ? ['The firewall filters more than was agreed'] : [], isUrgent: gone.length > 0 };
  }
  if (topic === 'PEERS') {
    return { bads: [...Object.keys(added).map((name) => `New peer: ${name}`), ...Object.keys(changed).map((name) => `${name} may use other addresses`)], warnings: Object.keys(removed).map((name) => `Peer gone: ${name}`), isUrgent: false };
  }
  if (topic === 'OUTSIDE') {
    const port = (name: string): string => name.replace(/ on .*/, '');
    return { bads: [...new Set(Object.keys(added).map((name) => `${port(name)} is open from outside`))], warnings: [...new Set(Object.keys(removed).map((name) => `${port(name)} is not open any more`))], isUrgent: false };
  }
  if (topic === 'LISTENING') {
    const plain = (name: string): string => name.replace(/ on .*/, '');
    const say = (word: string, lines: Lines): string[] => [...new Set(Object.entries(lines).map(([name, value]) => `${word}: ${withValue(plain(name), value)}`))];
    return { bads: [...say('New', added), ...new Set(Object.entries(changed).map(([name, [before, after]]) => `${plain(name)}: now ${after}, before ${before}`))], warnings: say('Gone', removed), isUrgent: false };
  }
  if (topic === 'LOGINS') return { bads: Object.keys(added).map((name) => `Never seen before: ${shortKey(name)}`), warnings: [], isUrgent: false };
  if (topic === 'SUDO') return { bads: Object.keys(added).length > 0 ? [many(Object.keys(added).length, 'new rule')] : [], warnings: Object.keys(removed).length > 0 ? [`${many(Object.keys(removed).length, 'rule')} gone`] : [], isUrgent: false };
  if (topic === 'KEYS') {
    const who = (names: string[]): string => [...new Set(names.map((name) => name.replace(/^\S+ of /, '')))].join(', ');
    const [news, less, other] = [added, removed, changed].map((part) => Object.keys(part)) as [string[], string[], string[]];
    return { bads: [...(news.length > 0 ? [`${many(news.length, 'new key')} for ${who(news)}`] : []), ...(other.length > 0 ? [`Other limits of a key for ${who(other)}`] : [])], warnings: less.length > 0 ? [`${many(less.length, 'key')} gone for ${who(less)}`] : [], isUrgent: false };
  }
  if (topic === 'FILES') return { bads: [...Object.keys(added).map((name) => `New: ${name}`), ...Object.keys(changed).map((name) => `Changed: ${name}`)], warnings: Object.keys(removed).map((name) => `Gone: ${name}`), isUrgent: false };
  if (topic === 'JOBS' || topic === 'STARTS') {
    // What a package brings was installed by somebody who may do that, or by the updates of the night.
    const isPacked = ([, value]: [string, string]): boolean => value.startsWith('of the package ');
    const news = Object.entries(added);
    const words = Object.entries(changed).map(([name]) => `Changed: ${name}`);
    return { bads: [...news.filter((line) => !isPacked(line)).map(([name]) => `New: ${name}`), ...words], warnings: [...news.filter(isPacked).map(([name, value]) => `New: ${withValue(name, value.split(':')[0]!)}`), ...Object.keys(removed).map((name) => `Gone: ${name}`)], isUrgent: false };
  }
  return {
    bads: [...Object.entries(added).map(([name, value]) => `New: ${withValue(name, value)}`), ...Object.entries(changed).map(([name, [before, after]]) => `${name}: now ${after}, before ${before}`)],
    warnings: Object.entries(removed).map(([name, value]) => `Gone: ${withValue(name, value)}`), isUrgent: false,
  };
}

const LISTENS = /^TCP (\d+) on (.+)$/;
/** Whether one of the loaded rules that let something in names this port. Null: there is no firewall that would have to. */
export function isAllowed(rules: Lines, port: number, family: 'IPv4' | 'IPv6'): boolean | null {
  if (rules[`Incoming ${family} is filtered`] !== 'yes') return null;
  const fits = (text: string): boolean => text.split(',').some((part) => { const [from, to = from] = part.trim().split(/[-:]/).map(Number); return port >= from! && port <= to!; });
  return Object.keys(rules).some((rule) => {
    if (!/\baccept\b/i.test(rule) || rule.startsWith(family === 'IPv4' ? 'IPv6 ' : 'IPv4 ') || rule.startsWith(family === 'IPv4' ? 'nft ip6 ' : 'nft ip ')) return false;
    const ports = /--dports? ([\d,:]+)/.exec(rule)?.[1] ?? /\bdport (?:\{([^}]*)\}|([\d-]+))/.exec(rule)?.slice(1).find(Boolean);
    return ports !== undefined && fits(ports);
  });
}

/** Why a port may be open that was found from outside: neither side sees that alone. */
export function remarkFor(name: string, listening: Lines, rules: Lines): string {
  const [, port, address = ''] = /^TCP (\d+) on (.+)$/.exec(name) ?? [];
  if (!port) return '';
  const family = address.includes(':') ? 'IPv6' : 'IPv4';
  const by = Object.entries(listening).find(([line]) => LISTENS.exec(line)?.[1] === port)?.[1];
  const isContainer = Object.keys(rules).some((rule) => rule.startsWith(family) && / nat DOCKER /.test(rule) && new RegExp(`--dport ${port}\\b`).test(rule));
  if (isContainer) return `${by ? `${by}. ` : ''}Docker lets it in, past the rules for incoming traffic`;
  if (!by && Object.keys(listening).length > 0) return 'No program here listens on it: something in front of the server answers, or passes it on, such as a router';
  const allowed = isAllowed(rules, Number(port), family);
  return `${by ?? ''}${allowed === false ? `${by ? ', but no' : 'No'} rule names this port` : ''}`;
}
