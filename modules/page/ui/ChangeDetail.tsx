'use client';

import { AlertBanner, Badge, Button, Card, PageHeader } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import type { ChangeRow, PageChangeDetails } from '../page.types';

type Different = Exclude<ChangeRow, { kind: 'SAME' }>;

function Side({ row, side }: { row: Different; side: 'ADDED' | 'REMOVED' }) {
  const isOther = row.kind !== 'CHANGED' && row.kind !== side;
  // On a phone the two sides stand below each other, and an empty one would only take room.
  if (isOther) return <div aria-hidden="true" className="hidden bg-surface-sunken md:block" />;
  const Mark = side === 'ADDED' ? 'ins' : 'del';
  const color = side === 'ADDED' ? 'bg-success-subtle text-success-fg' : 'bg-error-subtle text-error-fg';
  return (
    <p className={`min-w-0 border-l-4 px-3 py-1.5 break-words ${side === 'ADDED' ? 'border-success' : 'border-error'}`}>
      <span className="sr-only">{side === 'ADDED' ? 'New: ' : 'Old: '}</span>
      {row.pieces.filter(({ kind }) => kind === 'SAME' || kind === side).map(({ kind, text }, index) => (kind === 'SAME' ? <span key={index}>{text}</span> : <Mark key={index} className={`rounded-sm no-underline ${color}`}>{text}</Mark>))}
    </p>
  );
}

function Row({ row, onIgnore }: { row: ChangeRow; onIgnore: (pattern: string) => void }) {
  if (row.kind === 'SAME') {
    return row.hidden > 0
      ? <p className="bg-surface-sunken px-3 py-1 text-xs text-text-secondary">{row.hidden === 1 ? '1 line is the same' : `${row.hidden} lines are the same`}</p>
      : <>{row.lines.map((line, index) => <p key={index} className="px-4 py-1 break-words text-text-secondary">{line}</p>)}</>;
  }
  const { ignore } = row;
  return (
    <div>
      <div className="grid md:grid-cols-2"><Side row={row} side="REMOVED" /><Side row={row} side="ADDED" /></div>
      {ignore && <div className="flex justify-end px-3 pb-1"><Button size="sm" variant="ghost" onClick={() => onIgnore(ignore)}>{row.kind === 'CHANGED' ? 'Ignore such changes from now on' : 'Ignore this line from now on'}</Button></div>}
    </div>
  );
}

/** What was different, old and new side by side. All of it is text of strangers and stays text. */
export function ChangeDetail({ changeId }: { changeId: string }) {
  const path = `/changes/${encodeURIComponent(changeId)}`;
  const { data: change, error, reload } = useApi<PageChangeDetails>(path);
  const [message, setMessage] = useState<{ variant: 'success' | 'error'; text: string } | null>(null);
  const isNew = change?.isRead === false;
  // Who opens it has read it.
  useEffect(() => { if (isNew) void axiosInstance.patch(path, { isRead: true }).catch(() => undefined); }, [isNew, path]);

  if (!change) return <LoadState error={error} />;
  const act = (work: () => Promise<unknown>, text: string): void => { work().then(() => { setMessage({ variant: 'success', text }); reload(); }, (problem: unknown) => setMessage({ variant: 'error', text: errorMessage(problem) })); };
  const { site, watch, rows, isKept } = change;
  return (
    <div className="space-y-4">
      <PageHeader title={site.name} subtitle={watch.name} badge={isKept ? <Badge variant="success">Kept</Badge> : undefined} />
      <div className="flex flex-wrap gap-2">
        <Button as="a" href={watch.url} target="_blank" rel="noreferrer noopener">{watch.watchKind === 'PAGE' ? 'Open the page' : 'Open the address'}</Button>
        <Button variant="outline" onClick={() => act(() => axiosInstance.patch(path, { isKept: !isKept }), isKept ? 'It is no longer kept.' : 'It is kept, with both texts.')}>{isKept ? 'Do not keep' : 'Keep'}</Button>
        <Button as={Link} href={`/watches/${change.watchId}`} variant="outline">Watch</Button>
      </div>
      {message && <AlertBanner variant={message.variant} message={message.text} />}
      <Card title="What changed">
        <p className="mb-3 text-sm text-text-secondary"><Time value={change.foundAt} />: {change.summary ?? `${change.addedWords} words new, ${change.removedWords} gone`}</p>
        {rows === null && (
          <div className="space-y-3 text-sm">
            {watch.watchKind === 'PAGE' && <p className="text-text-secondary">The whole texts are not kept any more. This is the beginning of what changed.</p>}
            {change.removedText && <p className="border-l-4 border-error px-3 break-words whitespace-pre-line text-text-primary">{change.removedText}</p>}
            {change.addedText && <p className="border-l-4 border-success px-3 break-words whitespace-pre-line text-text-primary">{change.addedText}</p>}
          </div>
        )}
        {rows && (rows.every(({ kind }) => kind === 'SAME') ? <p className="text-sm text-text-secondary">With the patterns of today, nothing of it is left: all of it is ignored now.</p> : (
          <div className="overflow-hidden rounded-lg border border-border text-sm text-text-primary">
            <div className="hidden border-b border-border text-xs font-medium text-text-secondary md:grid md:grid-cols-2"><p className="px-4 py-2">Before</p><p className="px-4 py-2">Now</p></div>
            {rows.map((row, index) => <Row key={index} row={row} onIgnore={(pattern) => act(() => axiosInstance.post(`${path}/ignore`, { pattern }), 'From now on this is ignored. You can take it back in the settings of the watch.')} />)}
          </div>
        ))}
        {(change.shots.before || change.shots.after) && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {(['before', 'after'] as const).map((side) => change.shots[side] && (
              <figure key={side} className="space-y-1">
                <figcaption className="text-xs font-medium text-text-secondary">{side === 'before' ? 'Before' : 'Now'}, without most of its pictures</figcaption>
                {/* eslint-disable-next-line @next/next/no-img-element -- behind the sign-in, so nothing may keep a copy of it */}
                <a href={`/api${path}/shot?side=${side}`} target="_blank" rel="noreferrer"><img src={`/api${path}/shot?side=${side}`} alt={side === 'before' ? 'The page before' : 'The page now'} loading="lazy" className="max-h-96 w-full rounded-lg border border-border object-cover object-top" /></a>
              </figure>
            ))}
          </div>
        )}
        {change.isCut && <p className="mt-3 text-sm text-text-secondary">Only the beginning is shown.</p>}
      </Card>
    </div>
  );
}
