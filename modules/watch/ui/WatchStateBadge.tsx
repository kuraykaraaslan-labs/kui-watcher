'use client';

import { Badge } from '@kuraykaraaslan/kui-react/ui';
import { isPublished, type WatchRow, type WatchState } from '../watch.types';

type Shown = WatchState | 'PAUSED' | 'NOT_MEASURED' | 'READ' | 'BLOCKED' | 'BROKEN';
const LOOKS: Record<Shown, { text: string; variant: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  NEW: { text: 'Not checked yet', variant: 'info' },
  UP: { text: 'Up', variant: 'success' },
  SLOW: { text: 'Slow', variant: 'warning' },
  SUSPECT: { text: 'Looking again', variant: 'warning' },
  ONE_PLACE: { text: 'Down from one place', variant: 'warning' },
  DOWN: { text: 'Down', variant: 'error' },
  READ: { text: 'Watched', variant: 'success' },
  BLOCKED: { text: 'Blocked', variant: 'error' },
  BROKEN: { text: 'Not readable', variant: 'error' },
  PAUSED: { text: 'Paused', variant: 'neutral' },
  NOT_MEASURED: { text: 'Not measured', variant: 'neutral' },
};

type Standing = Pick<WatchRow, 'watchKind' | 'watchState' | 'isPaused' | 'isMeasured' | 'lastReason'>;
/** A state that is known to be old must not look like a fresh one. */
export function shownState({ watchKind, watchState, isPaused, isMeasured, lastReason }: Standing): Shown {
  if (isPaused) return 'PAUSED';
  if (!isMeasured) return 'NOT_MEASURED';
  // What others publish is not up or down for us, but can be read or not.
  if (isPublished(watchKind) && watchState === 'DOWN') return lastReason === 'BLOCKED' || lastReason === 'ROBOTS' ? 'BLOCKED' : 'BROKEN';
  return isPublished(watchKind) && watchState === 'UP' ? 'READ' : watchState;
}
export const stateText = (watch: Standing): string => LOOKS[shownState(watch)].text;
/** The worst first. */
export const stateRank = (watch: Standing): number => ['DOWN', 'BLOCKED', 'BROKEN', 'ONE_PLACE', 'SUSPECT', 'SLOW', 'NOT_MEASURED', 'NEW', 'UP', 'READ', 'PAUSED'].indexOf(shownState(watch));

export function WatchStateBadge({ watch }: { watch: Standing }) {
  const { text, variant } = LOOKS[shownState(watch)];
  return <Badge variant={variant} dot className="whitespace-nowrap">{text}</Badge>;
}
