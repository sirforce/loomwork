import { cn } from '@/lib/utils';
import { counterState } from '@/lib/seo';

const STATE_CLASS = {
  empty: 'text-muted-foreground',
  ok: 'text-muted-foreground',
  long: 'text-amber-700 dark:text-amber-400',
  over: 'text-destructive',
} as const;

const STATE_TITLE = {
  empty: 'Empty',
  ok: 'Within what search results show',
  long: 'Longer than search results show; it will be cut off',
  over: 'Over the maximum length',
} as const;

/** "45/60": length against the recommended length, flagged when long or over the maximum. */
export function CharCounter({ length, recommended, max, className }: { length: number; recommended: number; max: number; className?: string }) {
  const state = counterState(length, recommended, max);
  return (
    <span data-state={state} title={STATE_TITLE[state]} className={cn('text-xs tabular-nums', STATE_CLASS[state], className)}>
      {length}/{recommended}
    </span>
  );
}
