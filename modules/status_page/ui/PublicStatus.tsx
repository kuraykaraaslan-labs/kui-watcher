import { cn } from '@/libs/utils/cn';
import type { PublicPage, PublicState } from '../status_page.types';

const WORDS: Record<PublicState, string> = { UP: 'Works', DOWN: 'Down', MAINTENANCE: 'Maintenance', UNKNOWN: 'Not measured' };
const COLORS: Record<PublicState, string> = { UP: 'bg-success', DOWN: 'bg-error', MAINTENANCE: 'bg-info', UNKNOWN: 'bg-border' };
const at = (text: string): string => `${text.slice(0, 10)} ${text.slice(11, 16)} UTC`;

function overall(items: PublicPage['items']): { text: string; state: PublicState } {
  const count = (state: PublicState): number => items.filter((item) => item.state === state).length;
  if (count('DOWN') > 0) return { text: count('DOWN') === items.length ? 'Everything is down' : `${count('DOWN')} of ${items.length} down`, state: 'DOWN' };
  if (count('MAINTENANCE') > 0) return { text: 'Maintenance is going on', state: 'MAINTENANCE' };
  return count('UP') === items.length ? { text: 'Everything works', state: 'UP' } : { text: count('UP') === 0 ? 'Not measured now' : 'What is measured works', state: 'UNKNOWN' };
}

/** Made on the server only: nothing of it is sent as data beside the page. */
export function PublicStatus({ page: { title, items, incidents, maintenances, madeAt } }: { page: PublicPage }) {
  const all = overall(items);
  return (
    <main id="main-content" className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-text-primary">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p role="status" className="flex items-center gap-3 rounded-xl border border-border bg-surface-raised p-4 text-lg font-medium"><span aria-hidden className={cn('size-3 shrink-0 rounded-full', COLORS[all.state])} />{all.text}</p>
      {maintenances.map(({ labels, from, until }) => <p key={`${from}${until}${labels.join()}`} className="rounded-xl border border-border bg-surface-raised p-4 text-sm">{from ? `Planned maintenance from ${at(from)} to ${at(until)}` : `Maintenance until ${at(until)}`}: {labels.join(', ')}</p>)}
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-raised">
        {items.map(({ label, state, uptime, address, days }) => (
          <li key={label} className="space-y-2 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="font-medium break-words">{address ? <a href={address} rel="noreferrer noopener" className="underline-offset-2 hover:underline">{label}</a> : label}</span>
              <span className="flex items-center gap-2 text-sm text-text-secondary"><span aria-hidden className={cn('size-2 rounded-full', COLORS[state])} />{WORDS[state]}</span>
            </div>
            <div role="img" aria-label={`The last ${days.length} days: ${uptime} up, ${days.filter((day) => day.state === 'DOWN').length} days with a failure`} className="flex h-8 items-stretch gap-px">
              {days.map((day) => <span key={day.day} title={`${day.day}: ${day.uptime === '–' ? WORDS[day.state] : day.uptime}`} className={cn('min-w-0 flex-1 rounded-sm', COLORS[day.state])} />)}
            </div>
            <p className="flex justify-between text-xs text-text-secondary"><span>{days.length} days ago</span><span className="tabular-nums">{uptime} up</span><span>today</span></p>
          </li>
        ))}
      </ul>
      <section className="space-y-3">
        <h2 className="text-lg font-medium">The last 14 days</h2>
        {incidents.length === 0 ? <p className="text-sm text-text-secondary">No failures.</p> : (
          <ul className="space-y-3">
            {incidents.map(({ labels, since, until, causes }) => (
              <li key={`${since}${labels.join()}`} className="rounded-xl border border-border bg-surface-raised p-4 text-sm">
                <p className="font-medium">{labels.join(', ')}{causes.length > 0 ? `: ${causes.join(', ')}` : ''}</p>
                <p className="text-text-secondary">{at(since)} to {until ? at(until) : 'now'}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs text-text-secondary">As of {at(madeAt)}</p>
    </main>
  );
}
