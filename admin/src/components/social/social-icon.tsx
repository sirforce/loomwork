import { ICONS } from '@/lib/social/icons';
import { cn } from '@/lib/utils';

/** A network's icon as the starters draw it; decorative (the link or button around it carries the name). */
export function SocialIcon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  const icon = ICONS[name] ?? ICONS.link!;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" className={cn('shrink-0', className)}>
      {icon.stroke ? (
        <path d={icon.d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d={icon.d} fill="currentColor" />
      )}
    </svg>
  );
}
