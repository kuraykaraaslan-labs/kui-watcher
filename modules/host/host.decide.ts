import type { Standing, Verdict } from '@/modules/watch/watch.decide';
import type { CheckReason } from '@/modules/watch/watch.types';
import { rulesFor, shownValue, topicOf, type Rule } from './host.topics';
import { MB, type HostReportInput, type Limits } from './host.types';

const DAY_MS = 86_400_000;
/** A disk that would be full so soon is told, however much is free now. */
const FULL_SOON_SECONDS = 3_600;
const FILLING_PERCENT = 75;
const FULL_IN_DAYS_SECONDS = 3 * 86_400;
const RESTART_DAYS = 7;
const SUPPORT_DAYS = 60;
/** Started again by itself so often within ten minutes: it comes up and falls over. */
const MOST_RESTARTS = 3;
/** Once told, it has to get a little better than the limit before it counts as well. */
const EASE = 0.05;
const JUMP_MINUTES = 10;
/** End of the free support, by distribution and version. */
const SUPPORT: Record<string, string> = {
  'debian 11': '2026-08-31', 'debian 12': '2028-06-30', 'debian 13': '2030-06-30',
  'ubuntu 20.04': '2025-05-31', 'ubuntu 22.04': '2027-05-31', 'ubuntu 24.04': '2029-05-31', 'ubuntu 26.04': '2031-05-31',
};

/** What the past says about a value. */
export type Past = {
  /** The least and the most in the last minutes, or null if that much is not known. */
  range: (key: string, minutes: number) => Promise<{ min: number; max: number } | null>;
  /** How much it grows each second, over the last half hour and over the last day; null if it is not clear. */
  growth: (key: string) => Promise<{ quick: number | null; steady: number | null }>;
  /** Its middle over the last week, or null if less than a day is known. */
  usual: (key: string) => Promise<number | null>;
  /** How often each unit had been started again by itself ten minutes ago; null if nobody knows. */
  restarts: () => Promise<Record<string, number> | null>;
};
/** `isSure`: one report is enough. Otherwise the next one has to say the same. */
export type Judgement = { verdict: Verdict | null; unknown?: { reason: CheckReason; detail: string }; isSure: boolean };

const bad = (reason: CheckReason, detail: string): Verdict => ({ result: 'FAILED', reason, detail: detail.slice(0, 1_000) });
const attention = (detail: string): Verdict => ({ result: 'SLOW', reason: 'LIMIT', detail: detail.slice(0, 1_000) });
const FINE: Verdict = { result: 'OK', reason: null, detail: null };
const list = (items: string[]): string => items.slice(0, 10).join('; ') + (items.length > 10 ? `; and ${items.length - 10} more` : '');
const inTime = (seconds: number): string => (seconds < 7_200 ? `${Math.max(1, Math.round(seconds / 60))} minutes` : seconds < 172_800 ? `${Math.round(seconds / 3_600)} hours` : `${Math.round(seconds / 86_400)} days`);

async function overLimit(rule: Rule, value: number, past: Past, isTold: boolean): Promise<'BAD' | 'WARN' | null> {
  const isOver = (limit: number | undefined, seen: number): boolean => {
    if (limit === undefined) return false;
    const eased = isTold ? limit * (rule.isLow ? 1 + EASE : 1 - EASE) : limit;
    return rule.isLow ? seen <= eased : seen >= eased;
  };
  const level = isOver(rule.bad, value) ? 'BAD' : isOver(rule.warn, value) ? 'WARN' : null;
  if (!level || !rule.minutes) return level;
  const range = await past.range(rule.key, rule.minutes);
  if (!range) return null;
  const mildest = rule.isLow ? range.max : range.min;
  return isOver(rule.bad, mildest) ? 'BAD' : isOver(rule.warn, mildest) ? 'WARN' : null;
}

async function judgeValues(rules: Rule[], values: (rule: Rule) => number | undefined, past: Past, isTold: boolean): Promise<{ bads: string[]; warnings: string[] }> {
  const [bads, warnings]: [string[], string[]] = [[], []];
  for (const rule of rules) {
    const value = values(rule);
    if (value === undefined) continue;
    const level = await overLimit(rule, value, past, isTold);
    const text = `${rule.label}: ${shownValue(value, rule.unit)}${rule.minutes ? ` for ${inTime(rule.minutes * 60)}` : ''}`;
    if (rule.jump && value >= rule.least!) {
      const [range, usual] = [await past.range(rule.key, JUMP_MINUTES), await past.usual(rule.key)];
      if (range && usual !== null && range.min >= rule.least! && range.min >= usual * rule.jump * (isTold ? 0.5 : 1)) warnings.push(`${rule.label}: ${shownValue(value, rule.unit)}, usually ${shownValue(usual, rule.unit)}`);
    }
    if (level) (level === 'BAD' ? bads : warnings).push(text);
    else if (rule.key.startsWith('disk:')) {
      const { quick, steady } = await past.growth(rule.key);
      // Below that, a large file that is being written looks the same as a disk that fills up.
      const [soon, days] = [value >= FILLING_PERCENT ? quick : null, steady].map((slope) => (slope && slope > 0 ? (100 - value) / slope : Infinity)) as [number, number];
      const name = rule.key.slice('disk:'.length);
      if (soon < FULL_SOON_SECONDS) bads.push(`${name} is full in ${inTime(soon)} if this goes on, now ${shownValue(value, '%')}`);
      else if (days < FULL_IN_DAYS_SECONDS) warnings.push(`${name} is full in ${inTime(days)} if this goes on, now ${shownValue(value, '%')}`);
    }
  }
  return { bads, warnings };
}

/** Which list of the agent holds a kind of service. One that came too late leaves out what it holds, and that is no failure. */
const LISTS: Record<string, string[]> = { peer: ['wireguard'], container: ['docker', 'incus'], refused: ['firewall'], logins: ['events'] };
const isUnread = ({ unread }: HostReportInput, lists: string[]): boolean => unread.some((text) => lists.includes(text.split(':')[0]!));
const LATE: Judgement = { verdict: null, unknown: { reason: 'NO_REPORT', detail: 'The server was too busy to answer the agent in time.' }, isSure: true };

const isRunning = (state: string | undefined): boolean => state === 'running' || state === 'exited' || state === 'reload';

/** How one topic of a server stands, by its newest report. */
export async function judgeHost(text: string, report: HostReportInput, own: Limits | null, past: Past, isTold: boolean, now: Date): Promise<Judgement> {
  const topic = topicOf(text);
  if (!topic || topic.kind === 'STATE') return { verdict: null, unknown: { reason: 'NO_REPORT', detail: 'This is not known any more.' }, isSure: true };
  const verdictOf = (reason: CheckReason, bads: string[], warnings: string[], isSure = true): Judgement => ({ verdict: bads.length > 0 ? bad(reason, list([...bads, ...warnings])) : warnings.length > 0 ? attention(list(warnings)) : FINE, isSure });
  if (topic.kind === 'UNIT') {
    const [state] = report.units[topic.name] ?? [];
    if (!state && isUnread(report, ['units'])) return LATE;
    if (!isRunning(state)) return { verdict: bad('SERVICE', state ? `It is "${state}"` : 'It does not run'), isSure: false };
    const { bads, warnings } = await judgeValues(rulesFor(text, report, own), () => (report.units[topic.name]![2] ?? 0) * MB, past, isTold);
    return verdictOf('LIMIT', bads, warnings);
  }
  const rules = rulesFor(text, report, own);
  if (topic.kind === 'SERVICE') {
    const item = report.items?.find(({ kind, name }) => kind === topic.service && name === topic.name);
    if (!item) {
      const needsRoot = ['peer', 'wireguard', 'openvpn', 'docker', 'container', 'bans', 'refused', 'logins'].includes(topic.service);
      if (needsRoot && !report.hasRoot) return { verdict: null, unknown: { reason: 'NO_REPORT', detail: 'The part of the agent that reads this does not run: look at kui-watcher-agent-root.timer.' }, isSure: true };
      if (isUnread(report, LISTS[topic.service] ?? [topic.service, 'units', 'greetings'])) return LATE;
      return { verdict: bad('SERVICE', 'It is not there any more'), isSure: false };
    }
    if (item.problem) return { verdict: bad('SERVICE', item.problem), isSure: false };
    const { bads, warnings } = await judgeValues(rules, ({ short }) => item.values[short], past, isTold);
    return verdictOf('LIMIT', bads, warnings, bads.length === 0);
  }
  const { bads, warnings } = await judgeValues(rules, ({ key }) => report.values[key], past, isTold);
  const { busiest } = report;
  const shares = (rows: [string, number][], unit: string): string => (rows.length > 0 ? `Most by: ${rows.map(([name, amount]) => `${name} ${amount}${unit}`).join(', ')}` : '');
  const withBusiest = (judgement: Judgement, words: string): Judgement => ({ ...judgement, verdict: judgement.verdict?.detail && words ? { ...judgement.verdict, detail: `${judgement.verdict.detail}. ${words}` } : judgement.verdict });
  switch (topic.name) {
    case 'MEMORY': return withBusiest(verdictOf('LIMIT', bads, warnings), shares(busiest.memory, ' MB'));
    case 'LOAD': return withBusiest(verdictOf('LIMIT', bads, warnings), shares(busiest.cpu, '%'));
    // An empty battery is no matter while it is being filled.
    case 'POWER': return report.values.onBattery ? verdictOf('LIMIT', bads, [...warnings, `Battery at ${shownValue(report.values.battery ?? 0, '%')}${report.values.batteryLeft && bads.length === 0 ? `, for about ${inTime(report.values.batteryLeft)}` : ''}`]) : { verdict: FINE, isSure: true };
    case 'HARDWARE': return report.hardware === null ? { verdict: null, unknown: { reason: 'NO_REPORT', detail: 'The part of the agent that reads this does not run: look at kui-watcher-agent-root.timer.' }, isSure: true } : verdictOf('HOST', report.hardware, []);
    case 'UNITS': {
      if (Object.keys(report.units).length === 0 && isUnread(report, ['units'])) return LATE;
      const before = await past.restarts();
      const failed = Object.entries(report.units).filter(([, [state]]) => state === 'failed').map(([name]) => `${name} failed`);
      const again = Object.entries(report.units).filter(([name, [, count]]) => before && count - (before[name] ?? 0) >= MOST_RESTARTS).map(([name, [, count]]) => `${name} was started again ${count - (before![name] ?? 0)} times in 10 minutes`);
      return verdictOf('SERVICE', [...failed, ...again], report.lateTimers.map((name) => `${name} is late by more than an hour`), false);
    }
    // Which programs these are stands in the panel only: it is a list of ways in.
    case 'HOLES': return withBusiest(verdictOf('LIMIT', bads, warnings), report.holes.length + report.old.length > 0 ? 'Which ones is in the panel' : '');
    case 'UPDATES': {
      const more: string[] = [];
      const waits = report.restartSince ? Math.floor((now.getTime() - Date.parse(report.restartSince)) / DAY_MS) : 0;
      if (waits >= RESTART_DAYS) more.push(`It has needed a restart for ${waits} days`);
      const end = SUPPORT[`${report.about?.osId} ${report.about?.osVersion}`];
      const left = end ? Math.floor((Date.parse(end) - now.getTime()) / DAY_MS) : Infinity;
      if (left <= SUPPORT_DAYS) more.push(left < 0 ? `${report.about!.os} gets no free updates since ${end}` : `${report.about!.os} gets free updates only until ${end}`);
      return verdictOf('LIMIT', bads, [...warnings, ...more]);
    }
    default: return verdictOf('LIMIT', bads, warnings);
  }
}

/** Reports come by themselves every minute, so nothing is asked again in between; the next report confirms or not. */
export function advanceHost({ state, streak }: Standing, result: Verdict['result'], isSure: boolean): Standing & { againSeconds: null } {
  const to = (next: Standing['state'], count = 0): Standing & { againSeconds: null } => ({ state: next, streak: count, againSeconds: null });
  if (result === 'FAILED') return to(isSure || state === 'SUSPECT' || state === 'DOWN' ? 'DOWN' : 'SUSPECT', isSure || state === 'SUSPECT' || state === 'DOWN' ? 0 : 1);
  if (state === 'DOWN' && !isSure && streak === 0) return to('DOWN', 1);
  return to(result === 'SLOW' ? 'SLOW' : 'UP');
}
