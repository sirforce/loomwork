import { cn } from '@/lib/utils';

/** Warp-over positions in the 3×3 weave: [x, y] of the gap and the warp segment drawn over it */
const WARP_OVER: ReadonlyArray<readonly [number, number]> = [
  [10, 10],
  [10, 82],
  [46, 46],
  [82, 10],
  [82, 82],
];

interface LoomworkMarkProps {
  className?: string;
  /** Colour of the gaps between threads; match the surface the mark sits on. */
  gapColor?: string;
  title?: string;
}

/**
 * The Loomwork "Weave" mark (brand/logo). Drawn from theme tokens, so it uses
 * the light-background colours in light mode and the on-dark colours in dark mode.
 */
export function LoomworkMark({ className, gapColor = 'hsl(var(--sidebar))', title = 'Loomwork' }: LoomworkMarkProps) {
  const warp = 'hsl(var(--brand-indigo))';
  const weft = 'hsl(var(--brand-saffron))';
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={title} className={cn('h-7 w-7 shrink-0', className)}>
      {[12, 48, 84].map((x) => (
        <rect key={`warp-${x}`} x={x} y={4} width={24} height={112} rx={12} fill={warp} />
      ))}
      {[12, 48, 84].map((y) => (
        <rect key={`weft-${y}`} x={4} y={y} width={112} height={24} rx={12} fill={weft} stroke={gapColor} strokeWidth={4} />
      ))}
      {WARP_OVER.map(([x, y]) => (
        <g key={`over-${x}-${y}`}>
          <rect x={x} y={y} width={28} height={28} fill={gapColor} />
          <rect x={x + 2} y={y - 2} width={24} height={32} fill={warp} />
        </g>
      ))}
    </svg>
  );
}

/** Mark plus the lowercase "loomwork" wordmark in Space Grotesk. */
export function LoomworkLogo({ className, gapColor }: { className?: string; gapColor?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LoomworkMark {...(gapColor && { gapColor })} />
      <span className="font-display text-lg font-semibold tracking-tight text-foreground">loomwork</span>
    </span>
  );
}
