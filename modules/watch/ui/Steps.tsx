'use client';

import type { CheckRow } from '@/modules/check/check.types';

type Props = Pick<CheckRow, 'nameMs' | 'connectMs' | 'tlsMs' | 'firstByteMs' | 'totalMs'>;

/** Where the time went. What is left after the first byte is the rest of the answer. */
export function Steps({ nameMs, connectMs, tlsMs, firstByteMs, totalMs }: Props) {
  if (totalMs === null) return null;
  const known = [nameMs, connectMs, tlsMs, firstByteMs].reduce<number>((sum, ms) => sum + (ms ?? 0), 0);
  const steps = [['Name', nameMs], ['Connection', connectMs], ['TLS', tlsMs], ['First byte', firstByteMs], ['Rest', Math.max(0, totalMs - known)], ['All', totalMs]] as const;
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {steps.map(([label, ms]) => (
        <div key={label}><dt className="text-xs text-text-secondary">{label}</dt><dd className="text-text-primary tabular-nums">{ms === null ? '–' : `${ms} ms`}</dd></div>
      ))}
    </dl>
  );
}
