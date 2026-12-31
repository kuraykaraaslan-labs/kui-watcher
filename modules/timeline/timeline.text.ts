import type { Deployment } from '@/modules/deployer/deployer.types';
import { STATES } from '@/modules/host/host.topics';
import { REASONS } from '@/modules/watch/watch.messages';
import type { CheckReason } from '@/modules/watch/watch.types';
import type { TimelineKind, TimelineRow } from './timeline.types';

/** As the database gives it: `data` holds what only this kind has. */
export type Found = { id: string; at: Date; kind: TimelineKind; place: string; hostId: string | null; data: Record<string, unknown> };
type Failed = { incidentId: string; watchName: string; reason: CheckReason | null; detail: string | null };

/** "Is it up?" needs no colon. */
const after = (name: unknown, text: string): string => `${name}${/[?!.]$/.test(String(name)) ? '' : ':'} ${text}`;
const words = (count: unknown): string => `${count} ${count === 1 ? 'word' : 'words'}`;
const DEPLOYED = { RUNNING: 'is running', READY: 'is finished', FAILED: 'failed' } as const;

function textOf(kind: TimelineKind, data: Record<string, unknown>): string {
  switch (kind) {
    case 'DEPLOYMENT': {
      const { number, status, commit, message } = data as unknown as Deployment;
      const what = [commit?.slice(0, 7), message].filter(Boolean).join(', ');
      return `Deployment ${number} ${DEPLOYED[status]}${what && `: ${what}`}`;
    }
    case 'AGREED': return `${data.by} agreed to a change: ${STATES[String(data.topic)]?.name ?? data.topic}${data.note ? ` (${data.note})` : ''}`;
    case 'DOWN': { const { watchName, reason, detail } = data as Failed; return after(watchName, `${reason ? REASONS[reason] : 'Failed'}${detail ? `. ${detail}` : ''}`); }
    case 'UP': return after(data.watchName, 'Well again');
    case 'PAGE': return after(data.watchName, String(data.summary ?? `${words(data.addedWords)} came, ${words(data.removedWords)} went`));
    default: return String(data.text);
  }
}
const hrefOf = ({ kind, hostId, data }: Found): string | null => (kind === 'DOWN' || kind === 'UP' ? `/incidents/${data.incidentId}` : kind === 'PAGE' ? `/changes/${data.changeId}` : hostId ? `/servers/${hostId}` : null);

export const rowOf = (found: Found): TimelineRow => ({ id: found.id, at: found.at.toISOString(), kind: found.kind, place: found.place, text: textOf(found.kind, found.data), href: hrefOf(found), isNew: found.data.isNew === true });
