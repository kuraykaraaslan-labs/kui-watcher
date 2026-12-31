'use client';

import { cn } from '@/libs/utils/cn';
import type { CheckResult, WatchListRow } from '../watch.types';

const COLORS: Record<CheckResult, string> = { OK: 'bg-success', SLOW: 'bg-warning', FAILED: 'bg-error', NOT_MEASURED: 'bg-border' };
const PLACES = 30;

/** The last checks as small bars, the newest on the right. The words are for those who do not see the colours. */
export function RecentChecks({ recent }: Pick<WatchListRow, 'recent'>) {
  const count = (wanted: CheckResult): number => recent.filter(({ result }) => result === wanted).length;
  const label = recent.length === 0 ? 'No checks yet' : `Last ${recent.length} checks: ${count('OK')} good, ${count('SLOW')} slow, ${count('FAILED')} failed, ${count('NOT_MEASURED')} not measured`;
  return (
    <div role="img" aria-label={label} title={label} className="flex h-5 items-stretch gap-px">
      {Array.from({ length: PLACES }, (_, place) => {
        const check = recent[place - (PLACES - recent.length)];
        return <span key={place} className={cn('w-1 rounded-sm', check ? COLORS[check.result] : 'bg-surface-sunken')} />;
      })}
    </div>
  );
}
