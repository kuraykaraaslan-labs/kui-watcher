'use client';

import { Badge } from '@kuraykaraaslan/kui-react/ui';
import type { WatchRow, WatchState } from '../watch.types';

type Shown = WatchState | 'PAUSED' | 'NOT_MEASURED';
const LOOKS: Record<Shown, { text: string; variant: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  NEW: { text: 'Not checked yet', variant: 'info' },
  UP: { text: 'Up', variant: 'success' },
  SLOW: { text: 'Slow', variant: 'warning' },
  SUSPECT: { text: 'Looking again', variant: 'warning' },
  DOWN: { text: 'Down', variant: 'error' },
  PAUSED: { text: 'Paused', variant: 'neutral' },
  NOT_MEASURED: { text: 'Not measured', variant: 'neutral' },
};

type Standing = Pick<WatchRow, 'watchState' | 'isPaused' | 'isMeasured'>;
/** A state that is known to be old must not look like a fresh one. */
export const shownState = ({ watchState, isPaused, isMeasured }: Standing): Shown => (isPaused ? 'PAUSED' : isMeasured ? watchState : 'NOT_MEASURED');
export const stateText = (watch: Standing): string => LOOKS[shownState(watch)].text;
/** The worst first. */
export const stateRank = (watch: Standing): number => ['DOWN', 'SUSPECT', 'SLOW', 'NOT_MEASURED', 'NEW', 'UP', 'PAUSED'].indexOf(shownState(watch));

export function WatchStateBadge({ watch }: { watch: Standing }) {
  const { text, variant } = LOOKS[shownState(watch)];
  return <Badge variant={variant} dot className="whitespace-nowrap">{text}</Badge>;
}
