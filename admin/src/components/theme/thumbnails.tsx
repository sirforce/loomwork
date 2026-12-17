/**
 * Small CSS-drawn pictures of each layout choice (no images): grey blocks for
 * text, a tinted block for photos, the primary colour for buttons.
 */
import { cn } from '@/lib/utils';

const Bar = ({ className }: { className?: string }) => <span className={cn('block h-1 rounded-full bg-current opacity-40', className)} />;
const Photo = ({ className }: { className?: string }) => <span className={cn('block bg-primary/25', className)} />;
const Frame = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn('flex h-full w-full flex-col gap-1 p-1.5', className)}>{children}</span>
);

export const radiusThumbs: Record<string, React.ReactNode> = Object.fromEntries(
  (
    [
      ['none', 'rounded-none'],
      ['subtle', 'rounded-[3px]'],
      ['soft', 'rounded-[8px]'],
      ['round', 'rounded-[16px]'],
    ] as const
  ).map(([key, cls]) => [
    key,
    <Frame key={key} className="items-center justify-center">
      <span className={cn('block h-9 w-14 border-2 border-current bg-background opacity-60', cls)} />
    </Frame>,
  ])
);

export const headerThumbs: Record<string, React.ReactNode> = {
  inline: (
    <Frame>
      <span className="flex items-center justify-between">
        <span className="block h-2 w-5 rounded-sm bg-current opacity-70" />
        <span className="flex gap-1">
          <Bar className="w-2" />
          <Bar className="w-2" />
          <Bar className="w-2" />
        </span>
      </span>
      <span className="mt-1 block h-px bg-current opacity-20" />
    </Frame>
  ),
  centered: (
    <Frame className="items-center">
      <span className="block h-2 w-7 rounded-sm bg-current opacity-70" />
      <span className="flex gap-1">
        <Bar className="w-2" />
        <Bar className="w-2" />
        <Bar className="w-2" />
      </span>
      <span className="block h-px w-full bg-current opacity-20" />
    </Frame>
  ),
  masthead: (
    <Frame className="items-center">
      <span className="block h-px w-full bg-current opacity-50" />
      <span className="block h-3 w-12 rounded-sm bg-current opacity-80" />
      <span className="block h-px w-full bg-current opacity-50" />
      <span className="flex gap-1">
        <Bar className="w-2" />
        <Bar className="w-2" />
        <Bar className="w-2" />
      </span>
    </Frame>
  ),
  minimal: (
    <Frame>
      <span className="flex items-center justify-between">
        <span className="block h-2 w-6 rounded-sm bg-current opacity-70" />
        <span className="flex flex-col gap-[2px]">
          <span className="block h-[2px] w-3 bg-current opacity-60" />
          <span className="block h-[2px] w-3 bg-current opacity-60" />
          <span className="block h-[2px] w-3 bg-current opacity-60" />
        </span>
      </span>
    </Frame>
  ),
};

export const heroThumbs: Record<string, React.ReactNode> = {
  split: (
    <Frame className="flex-row items-center gap-1.5">
      <span className="flex flex-1 flex-col gap-1">
        <Bar className="h-1.5 w-full opacity-70" />
        <Bar className="w-3/4" />
        <span className="block h-1.5 w-5 rounded-sm bg-primary" />
      </span>
      <Photo className="h-full flex-1 rounded-sm" />
    </Frame>
  ),
  'full-bleed': (
    <span className="relative block h-full w-full bg-primary/30">
      <span className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
      <span className="absolute bottom-1.5 left-1.5 flex flex-col gap-1">
        <span className="block h-1.5 w-10 rounded-full bg-white/90" />
        <span className="block h-1 w-7 rounded-full bg-white/70" />
      </span>
    </span>
  ),
  editorial: (
    <Frame className="gap-1">
      <span className="block h-2.5 w-full rounded-sm bg-current opacity-70" />
      <Photo className="h-5 w-full" />
      <Bar className="h-[2px] w-1/2" />
    </Frame>
  ),
  statement: (
    <Frame className="justify-center gap-1">
      <span className="block h-3 w-full rounded-sm bg-current opacity-80" />
      <span className="block h-3 w-3/4 rounded-sm bg-current opacity-80" />
      <span className="flex items-center gap-1">
        <span className="block h-1.5 w-5 rounded-sm bg-primary" />
        <Photo className="h-2 w-4 rounded-sm" />
      </span>
    </Frame>
  ),
};

const cardThumb = (card: string, body: React.ReactNode) => (
  <Frame className="flex-row items-stretch gap-1">
    {[0, 1, 2].map((i) => (
      <span key={i} className={cn('flex flex-1 flex-col overflow-hidden rounded-sm', card)}>
        {body}
      </span>
    ))}
  </Frame>
);

const cardBody = (
  <>
    <Photo className="h-5" />
    <span className="flex flex-col gap-[3px] p-[3px]">
      <Bar className="w-full" />
      <Bar className="w-2/3" />
    </span>
  </>
);

export const cardThumbs: Record<string, React.ReactNode> = {
  flat: cardThumb('', cardBody),
  bordered: cardThumb('border border-muted-foreground/50', cardBody),
  elevated: cardThumb('bg-background shadow-md', cardBody),
  overlay: cardThumb(
    'relative bg-primary/30',
    <span className="absolute inset-x-0 bottom-0 flex flex-col gap-[3px] bg-gradient-to-t from-black/50 to-transparent p-[3px] pt-3">
      <span className="block h-1 w-full rounded-full bg-white/90" />
      <span className="block h-1 w-2/3 rounded-full bg-white/70" />
    </span>
  ),
};

export const buttonThumbs: Record<string, React.ReactNode> = {
  square: <span className="m-auto mt-4 block h-5 w-14 bg-primary" />,
  rounded: <span className="m-auto mt-4 block h-5 w-14 rounded-md bg-primary" />,
  pill: <span className="m-auto mt-4 block h-5 w-14 rounded-full bg-primary" />,
  outline: <span className="m-auto mt-4 block h-5 w-14 rounded-md border-2 border-primary" />,
};

const densityThumb = (gap: string, pad: string) => (
  <span className={cn('flex h-full w-full flex-col', gap, pad)}>
    <Bar className="w-3/4 opacity-70" />
    <Bar className="w-full" />
    <Bar className="w-5/6" />
  </span>
);

export const densityThumbs: Record<string, React.ReactNode> = {
  compact: densityThumb('gap-[3px]', 'p-1.5'),
  comfortable: densityThumb('gap-[6px]', 'p-2'),
  spacious: densityThumb('gap-[10px]', 'p-2.5'),
};
