'use client';

import { AlertBanner, Badge, Button, Card, Input } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { Time } from '@/modules/common/ui/Time';
import { STATES } from '../host.topics';
import type { Difference, HostStateRow, Lines } from '../host.types';

const SIGNS = { added: { sign: '+', label: 'New', tone: 'bg-success-subtle text-success-fg' }, removed: { sign: '−', label: 'Gone', tone: 'bg-error-subtle text-error-fg' }, changed: { sign: '~', label: 'Changed', tone: 'bg-warning-subtle text-warning-fg' } } as const;

/** Text of a server or of its provider: always shown as text. */
function DifferenceList({ difference, remarks = {} }: { difference: Difference; remarks?: Lines }) {
  const rows = [
    ...Object.entries(difference.added).map(([name, value]) => ({ kind: 'added' as const, name, value })),
    ...Object.entries(difference.removed).map(([name, value]) => ({ kind: 'removed' as const, name, value })),
    ...Object.entries(difference.changed).map(([name, [before, after]]) => ({ kind: 'changed' as const, name, value: `${before || 'nothing'} → ${after || 'nothing'}` })),
  ];
  return (
    <ul className="space-y-1">
      {rows.map(({ kind, name, value }) => (
        <li key={`${kind} ${name}`} className={`flex gap-2 rounded px-2 py-1 font-mono text-xs ${SIGNS[kind].tone}`}>
          <span role="img" aria-label={SIGNS[kind].label}>{SIGNS[kind].sign}</span>
          <span className="min-w-0 break-all">{name}{value && `: ${value}`}{remarks[name] && <span className="block font-sans">{remarks[name]}</span>}</span>
        </li>
      ))}
    </ul>
  );
}
const countOf = ({ added, removed, changed }: Difference): number => Object.keys(added).length + Object.keys(removed).length + Object.keys(changed).length;

function StateCard({ hostId, row, onDone }: { hostId: string; row: HostStateRow; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [shown, setShown] = useState<'LINES' | 'VERSIONS' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { topic, title, lines, difference, agreed, versions, remarks, problem, hash, seenAt } = row;
  const count = countOf(difference);
  const names = Object.keys(lines);
  const isNew = agreed !== null && agreed.by === null;

  async function agree(): Promise<void> {
    setFailure(null);
    setBusy(true);
    try { await axiosInstance.post(`/hosts/${encodeURIComponent(hostId)}/states`, { topic, hash, note }); setNote(''); } catch (error) { setFailure(errorMessage(error)); } finally { setBusy(false); onDone(); }
  }
  return (
    <Card title={title} subtitle={STATES[topic]!.about} headerRight={<Badge variant={!agreed ? 'info' : count > 0 ? 'error' : isNew ? 'warning' : 'success'} dot>{!agreed ? 'Being looked at' : count > 0 ? 'Not as agreed' : isNew ? 'Not looked at yet' : 'As agreed'}</Badge>}>
      <div className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        {problem && <AlertBanner variant="warning" message={problem} />}
        {count > 0 && <DifferenceList difference={difference} remarks={remarks} />}
        {agreed && isNew && count === 0 && <p className="text-sm text-text-secondary">It was found like this on <Time value={agreed.at} />. Look through it; what you agree to is what later counts as right.</p>}
        {(count > 0 || isNew) && seenAt && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-60 flex-1"><Input id={`note-${topic}`} label="Note" hint="Why, for later" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></div>
            <Button loading={busy} disabled={busy} onClick={() => void agree()}>{count > 0 ? 'That was me' : 'It is right like this'}</Button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" aria-expanded={shown === 'LINES'} onClick={() => setShown(shown === 'LINES' ? null : 'LINES')}>{shown === 'LINES' ? 'Hide' : `Show all ${names.length}`}</Button>
          {versions.length > 1 && <Button size="sm" variant="outline" aria-expanded={shown === 'VERSIONS'} onClick={() => setShown(shown === 'VERSIONS' ? null : 'VERSIONS')}>{shown === 'VERSIONS' ? 'Hide' : 'Earlier versions'}</Button>}
        </div>
        {shown === 'LINES' && (
          <ul tabIndex={0} aria-label={title} className="max-h-96 divide-y divide-border overflow-auto rounded-lg border border-border">
            {names.length === 0 && <li className="px-3 py-2 text-sm text-text-secondary">Nothing</li>}
            {names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((name) => <li key={name} className="px-3 py-1.5 font-mono text-xs break-all text-text-primary">{name}{lines[name] && <span className="text-text-secondary">: {lines[name]}</span>}{remarks[name] && <span className="block font-sans text-text-secondary">{remarks[name]}</span>}</li>)}
          </ul>
        )}
        {shown === 'VERSIONS' && (
          <ol className="space-y-3">
            {versions.map((version) => (
              <li key={version.at} className="space-y-1">
                <p className="text-sm text-text-primary"><Time value={version.at} />, {version.by ?? 'found like this'}{version.note && `: ${version.note}`}</p>
                <DifferenceList difference={version.difference} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}

/** What was agreed to and what is, of one thing or of all. Not refreshed by itself, so that nothing changes under the button. */
export function StateCards({ hostId, topic }: { hostId: string; topic?: string }) {
  const { data, error, reload } = useApi<{ items: HostStateRow[] }>(`/hosts/${encodeURIComponent(hostId)}/states${topic ? `?${new URLSearchParams({ topic })}` : ''}`);
  if (error && !data) return <AlertBanner variant="warning" message={error} />;
  return <>{data?.items.filter((row) => row.watchId).map((row) => <StateCard key={row.topic} hostId={hostId} row={row} onDone={reload} />)}</>;
}
