import { Card } from '@kuraykaraaslan/kui-react/ui';
import { Time } from '@/modules/common/ui/Time';
import type { PictureView } from '@/modules/watch/watch.types';

const addressOf = (watchId: string, takenAt: string): string => `/api/watches/${watchId}/picture?at=${encodeURIComponent(takenAt)}`;

/** How the page looks now, in a box that keeps its size while there is no picture. */
export function PictureCard({ watchId, name, url, picture: { takenAt, problem, isPossible } }: { watchId: string; name: string; url: string; picture: PictureView }) {
  return (
    <Card title="How it looks">
      <div className="aspect-[8/5] w-full max-w-2xl overflow-hidden rounded-lg border border-border bg-surface-sunken">
        {takenAt
          // eslint-disable-next-line @next/next/no-img-element -- it needs the session, and has its final size already
          ? <a href={url} target="_blank" rel="noreferrer noopener"><img src={addressOf(watchId, takenAt)} alt={`${name}, how it looks now`} width={960} height={600} className="h-full w-full object-cover object-top" /></a>
          : <p className="flex h-full items-center justify-center p-4 text-center text-sm text-text-secondary">{isPossible ? 'The picture follows shortly' : 'Pictures need the browser. On the server of kui-watcher: kui-watcher-browser on'}</p>}
      </div>
      {takenAt && <p className="mt-2 text-sm text-text-secondary">Taken <Time value={takenAt} />, without signing in</p>}
      {problem && isPossible && <p className="mt-2 text-sm break-words text-text-secondary">The last try gave no picture: {problem}</p>}
    </Card>
  );
}

/** Small, for a list. The name stands beside it. */
export function PictureThumb({ watchId, picture }: { watchId: string; picture: PictureView | null }) {
  if (!picture?.isPossible) return null;
  return (
    <div className="hidden aspect-[8/5] w-20 shrink-0 overflow-hidden rounded border border-border bg-surface-sunken sm:block">
      {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
      {picture.takenAt && <img src={addressOf(watchId, picture.takenAt)} alt="" loading="lazy" width={80} height={50} className="h-full w-full object-cover object-top" />}
    </div>
  );
}
