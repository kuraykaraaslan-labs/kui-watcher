import { diffArrays, diffWordsWithSpace } from 'diff';

/** One piece of a comparison. Texts of strangers: show them as text only. */
export type Piece = { kind: 'SAME' | 'ADDED' | 'REMOVED'; text: string };
/** A line that changed, with its words; or a run of lines that stayed, of which only the number is told. */
export type Row = { kind: 'CHANGED' | 'ADDED' | 'REMOVED'; pieces: Piece[] } | { kind: 'SAME'; lines: string[] };
export type Comparison = { rows: Row[]; addedWords: number; removedWords: number };

const LIMIT_MS = 1_500;
/** Longer lines are shown as a whole. */
const MOST_LETTERS = 20_000;
const wordsIn = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const wordsOf = (line: string): Set<string> => new Set(line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** From 0 to 1: how many of their words two lines share. */
export function likeness(a: string, b: string): number {
  const [left, right] = [wordsOf(a), wordsOf(b)];
  if (left.size + right.size === 0) return a === b ? 1 : 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return (2 * shared) / (left.size + right.size);
}

function wordsBetween(before: string, after: string, until: number): Piece[] {
  const left = until - Date.now();
  const parts = left > 0 && before.length + after.length < MOST_LETTERS ? diffWordsWithSpace(before, after, { timeout: left }) : null;
  if (!parts) return [{ kind: 'REMOVED', text: before }, { kind: 'ADDED', text: after }];
  return parts.map(({ added, removed, value }) => ({ kind: added ? 'ADDED' : removed ? 'REMOVED' : 'SAME', text: value }));
}

/** Lines first, then the words of lines that belong together, in their order. */
function between(removed: string[], added: string[], until: number): Row[] {
  const rows: Row[] = [];
  let next = 0;
  for (const before of removed) {
    // Looked for only nearby: with thousands of new lines, comparing each with each would take minutes.
    const found = Date.now() > until ? -1 : added.slice(next, next + 30).findIndex((after) => likeness(before, after) >= 0.4);
    if (found < 0) { rows.push({ kind: 'REMOVED', pieces: [{ kind: 'REMOVED', text: before }] }); continue; }
    for (const line of added.slice(next, next + found)) rows.push({ kind: 'ADDED', pieces: [{ kind: 'ADDED', text: line }] });
    rows.push({ kind: 'CHANGED', pieces: wordsBetween(before, added[next + found]!, until) });
    next += found + 1;
  }
  for (const line of added.slice(next)) rows.push({ kind: 'ADDED', pieces: [{ kind: 'ADDED', text: line }] });
  return rows;
}

export function compare(before: string[], after: string[]): Comparison {
  const parts = diffArrays(before, after, { timeout: LIMIT_MS }) ?? [{ removed: true, added: false, value: before }, { removed: false, added: true, value: after }];
  const rows: Row[] = [];
  let [removed, added]: [string[], string[]] = [[], []];
  // For all lines together: one after the other, each with its own limit, would add up to minutes.
  const until = Date.now() + LIMIT_MS;
  const flush = (): void => { for (const row of between(removed, added, until)) rows.push(row); [removed, added] = [[], []]; };
  for (const part of parts) {
    if (part.removed) removed = removed.concat(part.value);
    else if (part.added) added = added.concat(part.value);
    else { flush(); rows.push({ kind: 'SAME', lines: part.value }); }
  }
  flush();
  const count = (kind: Piece['kind']): number => rows.reduce((sum, row) => sum + (row.kind === 'SAME' ? 0 : row.pieces.reduce((words, piece) => words + (piece.kind === kind ? wordsIn(piece.text) : 0), 0)), 0);
  return { rows, addedWords: count('ADDED'), removedWords: count('REMOVED') };
}

export const changedText = ({ rows }: Comparison, kind: 'ADDED' | 'REMOVED'): string => rows.flatMap((row) => (row.kind === 'SAME' ? [] : [row.pieces.filter((piece) => piece.kind === kind).map(({ text }) => text).join('')])).filter((text) => text.trim()).join('\n');
