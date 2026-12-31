'use client';

import { AlertBanner, Button } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import type { FetchAnswer } from '@/modules/fetcher/fetcher.types';
import type { Verdict } from '../watch.decide';
import { REASONS } from '../watch.messages';
import { Steps } from './Steps';

export type Trial = { verdict: Verdict; answer: FetchAnswer };

type Props = { trial: Trial; onStatus: (status: string) => void; onText: (text: string) => void };

/** What a check would find right now. The answer comes from strangers, so it is shown as text and never as a page. */
export function TrialResult({ trial: { verdict, answer }, onStatus, onText }: Props) {
  const [selected, setSelected] = useState('');
  // Fields have one line, so only the first line of a selection can be looked for.
  const readSelection = (): void => setSelected((window.getSelection()?.toString() ?? '').trim().split('\n')[0]!.trim().slice(0, 1_000));
  const title = verdict.result === 'OK' ? 'This would be fine' : verdict.result === 'SLOW' ? 'This would count as slow' : REASONS[verdict.reason!];
  const { name, connect, tls, firstByte, total } = answer.steps;
  return (
    <div className="space-y-3">
      <AlertBanner variant={verdict.result === 'OK' ? 'success' : verdict.result === 'SLOW' ? 'warning' : 'error'} title={title} message={verdict.detail ?? `Answered with ${answer.status} in ${total} ms.`} />
      <Steps nameMs={name} connectMs={connect} tlsMs={tls} firstByteMs={firstByte} totalMs={total} />
      {answer.redirects > 0 && <p className="text-sm break-all text-text-secondary">After {answer.redirects} {answer.redirects === 1 ? 'redirect' : 'redirects'}: {answer.url}</p>}
      {answer.text && <pre tabIndex={0} aria-label="Beginning of the answer" onMouseUp={readSelection} onKeyUp={readSelection} onTouchEnd={readSelection} className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-xs break-all whitespace-pre-wrap text-text-secondary">{answer.text}</pre>}
      <div className="flex flex-wrap items-center gap-2">
        {answer.status !== null && <Button type="button" size="sm" variant="outline" onClick={() => onStatus(String(answer.status))}>Expect status {answer.status}</Button>}
        {answer.text && <Button type="button" size="sm" variant="outline" disabled={!selected} onClick={() => onText(selected)}>Selected text must be there</Button>}
        {answer.text && !selected && <span className="text-xs text-text-secondary">Select a part of the answer that is always there.</span>}
      </div>
    </div>
  );
}
