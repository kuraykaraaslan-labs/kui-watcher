import { ARMS, FORK, STEM, STROKE_WIDTH, TILE_RADIUS, VIEW_BOX } from '@/brand/geometry.mjs';

/** The mark in the colours of the current theme. The files in brand/ carry fixed ones, because they cannot read tokens. */
export function BrandMark({ className = 'h-7 w-7', label }: { className?: string; label?: string }) {
  return (
    <svg viewBox={VIEW_BOX} className={`shrink-0 ${className}`} fill="none" strokeWidth={STROKE_WIDTH} strokeLinecap="round" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <rect width="64" height="64" rx={TILE_RADIUS} className="fill-brand-tile" />
      <rect x={STEM.x} y={STEM.y} width={STEM.width} height={STEM.height} rx={STEM.radius} className="fill-brand" />
      {ARMS.map((arm, index) => (
        <path key={arm.y} d={`M${FORK.x} ${FORK.y} L${arm.x} ${arm.y}`} className={index === 0 ? 'stroke-brand' : 'stroke-brand-new'} />
      ))}
    </svg>
  );
}

export function BrandLockup() {
  return (
    <span className="flex items-center gap-3.5">
      <BrandMark />
      <span className="truncate font-semibold tracking-tight text-text-primary" aria-label="kui-watcher" role="img">
        <span className="text-primary">kui</span> watcher
      </span>
    </span>
  );
}
