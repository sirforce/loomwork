'use client';

import { Badge } from '@/components/ui/badge';
import type { EnvironmentType } from '@/types';
import { cn } from '@/lib/utils';

interface EnvironmentBadgeProps {
  name: string;
  type: EnvironmentType;
  color?: string | null;
  className?: string;
}

const typeStyles: Record<EnvironmentType, string> = {
  DEVELOPMENT: 'bg-green-500 hover:bg-green-500/80',
  STAGING: 'bg-amber-500 hover:bg-amber-500/80',
  PRODUCTION: 'bg-red-500 hover:bg-red-500/80',
};

export function EnvironmentBadge({
  name,
  type,
  color,
  className,
}: EnvironmentBadgeProps) {
  const style = color
    ? { backgroundColor: color }
    : undefined;

  return (
    <Badge
      className={cn(
        'text-white border-transparent',
        !color && typeStyles[type],
        className
      )}
      style={style}
    >
      {name}
    </Badge>
  );
}
