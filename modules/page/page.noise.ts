import { runInNewContext } from 'node:vm';
import { diffArrays } from 'diff';
import { likeness } from './page.compare';

/** What the owner does not want to hear of, and what changes at every look. */
const LIMIT_MS = 500;
export const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOKENS = /\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
/** Dates and times change in all their parts, not only in the one that happened to move between two looks. */
const MONTH_OR_DAY = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|today|yesterday|am|pm)/i;
const anyOf = (token: string): string => (/^\p{N}+$/u.test(token) ? '\\d+' : '[^\\s]+');

export class PatternError extends Error {}

/** For a line that is there, or not there, as a whole. */
export const exactPattern = (line: string): string => `^${escaped(line)}$`;

/** Null, or why it cannot be used. */
export function patternProblem(pattern: string): string | null {
  try {
    new RegExp(pattern, 'giu');
    return null;
  } catch (error) {
    return (error as Error).message.slice(0, 200);
  }
}

/** Takes out what fits to a pattern. In a context with a time limit, because one bad expression can run for years. */
export function withoutNoise(lines: string[], patterns: string[]): string[] {
  if (patterns.length === 0) return lines;
  try {
    const cleaned = runInNewContext(`
      const expressions = JSON.parse(patterns).map((pattern) => new RegExp(pattern, 'giu'));
      JSON.stringify(JSON.parse(lines).map((line) => expressions.reduce((text, expression) => text.replace(expression, ' '), line)));`,
    { lines: JSON.stringify(lines), patterns: JSON.stringify(patterns) }, { timeout: LIMIT_MS }) as string;
    return (JSON.parse(cleaned) as string[]).map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => /[\p{L}\p{N}]/u.test(line));
  } catch (error) {
    throw new PatternError((error as { code?: string }).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? 'A pattern to ignore takes too long' : `A pattern to ignore does not work: ${(error as Error).message.slice(0, 200)}`);
  }
}

/** The line as a pattern: the words that differ, and all its numbers if one of them does, may be anything. */
export function patternFor(a: string, b: string): string | null {
  const [left, right] = [a.match(TOKENS) ?? [], b.match(TOKENS) ?? []];
  if (left.length !== right.length || left.length === 0) return null;
  const differs = left.map((token, i) => token !== right[i]);
  const hasNumber = left.some((token, i) => differs[i] && /^\p{N}+$/u.test(token));
  const parts = left.map((token, i) => (differs[i] || (hasNumber && (/^\p{N}+$/u.test(token) || MONTH_OR_DAY.test(token))) ? anyOf(token) : /^\s+$/.test(token) ? '\\s+' : escaped(token)));
  // Something of the line must stay, or it would fit to every other line.
  return left.some((token, i) => !differs[i] && /[\p{L}]{2}/u.test(token)) || (hasNumber && left.length > 1) ? `^${parts.join('')}$` : null;
}

export type Learned = { patterns: string[]; /** Lines that differ completely each time: best left out as a part of the page. */ unstable: string[] };

/** From several looks at a page within a short time: what differs between them says nothing. */
export function learnNoise(looks: string[][]): Learned {
  const patterns = new Set<string>();
  const unstable = new Set<string>();
  for (let i = 1; i < looks.length; i++) {
    let removed: string[] = [];
    const match = (added: string[]): void => {
      const rest = [...added];
      for (const line of removed) {
        const at = rest.findIndex((other) => patternFor(line, other) !== null && (likeness(line, other) > 0 || /\d/.test(line)));
        if (at < 0) { unstable.add(line); continue; }
        patterns.add(patternFor(line, rest[at]!)!);
        rest.splice(at, 1);
      }
      for (const line of rest) unstable.add(line);
      removed = [];
    };
    for (const part of diffArrays(looks[i - 1]!, looks[i]!)) {
      if (part.removed) removed = part.value;
      else if (part.added) match(part.value);
      else match([]);
    }
    match([]);
  }
  const expressions = [...patterns].map((pattern) => new RegExp(pattern, 'iu'));
  return { patterns: [...patterns], unstable: [...unstable].filter((line) => !expressions.some((expression) => expression.test(line))).slice(0, 50) };
}
