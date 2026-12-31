'use client';

import { useEffect, useState } from 'react';
import { axiosInstance } from '@/libs/axios';
import { cn } from '@/libs/utils/cn';
import { shownState, stateRank, stateText } from '@/modules/watch/ui/WatchStateBadge';
import type { Wall } from '../overview.types';

const REFRESH_MS = 10_000;
/** Older than this, what it shows is not true any more, and it must say so. */
const OLD_MS = 60_000;
const GOOD = ['UP', 'WELL', 'READ'];
const BAD = ['DOWN', 'SILENT', 'TROUBLE', 'BLOCKED', 'BROKEN'];
const minutes = (since: string, now: number): string => { const all = Math.max(0, Math.round((now - Date.parse(since)) / 60_000)); return all < 60 ? `${all} min` : all < 2_880 ? `${Math.floor(all / 60)} h ${all % 60} min` : `${Math.floor(all / 1_440)} days`; };

/** Read from across the room. Only names and states, so anybody may see it. */
export function WallScreen() {
  // With the time of the last answer, on the clock of this screen.
  const [last, setLast] = useState<{ data: Wall; cameAt: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const load = (): void => void axiosInstance.get<Wall>('/wall').then(({ data }) => setLast({ data, cameAt: Date.now() }), () => undefined);
    load();
    const timers = [setInterval(load, REFRESH_MS), setInterval(() => setNow(Date.now()), 1_000)];
    return () => { for (const timer of timers) clearInterval(timer); };
  }, []);
  if (!now) return null;
  const isOld = last !== null && now - last.cameAt > OLD_MS;
  const { open, attention, tiles } = last?.data ?? { open: [], attention: 0, tiles: [] };
  const [text, look] = !last ? ['Waiting for the first answer', 'bg-surface-raised text-text-primary'] : isOld ? ['No connection: this is old', 'bg-warning-subtle text-warning-fg']
    : open.length > 0 ? [open.length === 1 ? 'Something is down' : `${open.length} things are down`, 'bg-error-subtle text-error-fg'] : attention > 0 ? [`All up, ${attention} to look at`, 'bg-warning-subtle text-warning-fg'] : ['Everything is all right', 'bg-success-subtle text-success-fg'];
  return (
    <main id="main-content" className="flex min-h-dvh flex-col gap-4 bg-surface-base p-4 text-text-primary sm:gap-6 sm:p-8">
      <header className={cn('flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-6 sm:py-10', look)}>
        <h1 role="status" className="text-3xl font-semibold sm:text-6xl">{text}</h1>
        <p className="text-2xl tabular-nums sm:text-5xl">{new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
      </header>
      {open.length > 0 && <ul className="space-y-2 text-xl sm:text-3xl">{open.map(({ names, since }) => <li key={since + names.join()} className="flex flex-wrap justify-between gap-x-6"><span className="font-medium break-words">{names.join(', ')}</span><span className="tabular-nums text-text-secondary">for {minutes(since, now)}</span></li>)}</ul>}
      <ul className={cn('grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:gap-3', isOld && 'opacity-50')}>
        {[...tiles].sort((a, b) => stateRank(a.standing) - stateRank(b.standing) || a.name.localeCompare(b.name)).map(({ name, isServer, standing }) => {
          const shown = shownState(standing);
          return (
            <li key={`${isServer} ${name}`} className="flex items-start gap-3 rounded-xl border border-border bg-surface-raised p-3 sm:p-4">
              <span aria-hidden className={cn('mt-1.5 size-3 shrink-0 rounded-full sm:size-4', GOOD.includes(shown) ? 'bg-success' : BAD.includes(shown) ? 'bg-error' : ['PAUSED', 'NEW', 'NOT_MEASURED'].includes(shown) ? 'bg-border' : 'bg-warning')} />
              <span className="min-w-0"><span className="block font-medium break-words sm:text-lg">{name}</span><span className="text-sm text-text-secondary">{isServer ? `Server, ${stateText(standing).toLowerCase()}` : stateText(standing)}</span></span>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
