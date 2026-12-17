'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Content grid with responsive columns
 */
export function ContentGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid gap-4',
        'grid-cols-1',      // Mobile: 1 column
        'sm:grid-cols-2',   // Tablet: 2 columns
        'lg:grid-cols-3',   // Desktop: 3 columns
        'xl:grid-cols-4',   // Large: 4 columns
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Form layout with main content and sidebar
 */
export function FormLayout({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid gap-6',
        'grid-cols-1',              // Mobile: single column
        'lg:grid-cols-[1fr,320px]', // Desktop: main + sidebar
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Stack layout for vertical content
 */
export function Stack({
  children,
  gap = 'md',
  className,
}: {
  children: React.ReactNode;
  gap?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const gapClasses = {
    xs: 'gap-1',
    sm: 'gap-2',
    md: 'gap-4',
    lg: 'gap-6',
    xl: 'gap-8',
  };

  return (
    <div className={cn('flex flex-col', gapClasses[gap], className)}>
      {children}
    </div>
  );
}

/**
 * Inline layout for horizontal content
 */
export function Inline({
  children,
  gap = 'md',
  align = 'center',
  justify = 'start',
  wrap = true,
  className,
}: {
  children: React.ReactNode;
  gap?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'between' | 'around';
  wrap?: boolean;
  className?: string;
}) {
  const gapClasses = {
    xs: 'gap-1',
    sm: 'gap-2',
    md: 'gap-4',
    lg: 'gap-6',
    xl: 'gap-8',
  };

  const alignClasses = {
    start: 'items-start',
    center: 'items-center',
    end: 'items-end',
    stretch: 'items-stretch',
  };

  const justifyClasses = {
    start: 'justify-start',
    center: 'justify-center',
    end: 'justify-end',
    between: 'justify-between',
    around: 'justify-around',
  };

  return (
    <div
      className={cn(
        'flex',
        gapClasses[gap],
        alignClasses[align],
        justifyClasses[justify],
        wrap && 'flex-wrap',
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Container with max width and padding
 */
export function Container({
  children,
  size = 'default',
  className,
}: {
  children: React.ReactNode;
  size?: 'sm' | 'default' | 'lg' | 'full';
  className?: string;
}) {
  const sizeClasses = {
    sm: 'max-w-2xl',
    default: 'max-w-5xl',
    lg: 'max-w-7xl',
    full: 'max-w-full',
  };

  return (
    <div
      className={cn(
        'mx-auto px-4 sm:px-6 lg:px-8 w-full',
        sizeClasses[size],
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Responsive button with proper touch targets
 */
export function ResponsiveButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        'min-h-[44px]',       // Touch-friendly height
        'px-4 py-2',
        'text-sm lg:text-base',
        'rounded-md',
        'inline-flex items-center justify-center',
        'transition-colors',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Touch-friendly list item
 */
export function ListItem({
  children,
  onClick,
  className,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const Component = onClick ? 'button' : 'div';

  return (
    <Component
      onClick={onClick}
      className={cn(
        'w-full min-h-[48px] px-4 py-3',
        'flex items-center gap-3',
        'text-left',
        onClick && 'hover:bg-muted/50 active:bg-muted cursor-pointer',
        'transition-colors',
        className
      )}
    >
      {children}
    </Component>
  );
}

/**
 * Show content only on specific breakpoints
 */
export function Show({
  children,
  above,
  below,
}: {
  children: React.ReactNode;
  above?: 'sm' | 'md' | 'lg' | 'xl';
  below?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const aboveClasses = {
    sm: 'hidden sm:block',
    md: 'hidden md:block',
    lg: 'hidden lg:block',
    xl: 'hidden xl:block',
  };

  const belowClasses = {
    sm: 'sm:hidden',
    md: 'md:hidden',
    lg: 'lg:hidden',
    xl: 'xl:hidden',
  };

  let className = '';
  if (above) className = aboveClasses[above];
  if (below) className = belowClasses[below];

  return <div className={className}>{children}</div>;
}

/**
 * Design tokens for consistency
 */
export const designTokens = {
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
  },
  fontSize: {
    xs: '12px',
    sm: '14px',
    base: '16px',
    lg: '18px',
    xl: '20px',
    '2xl': '24px',
    '3xl': '30px',
  },
  radius: {
    sm: '4px',
    md: '6px',
    lg: '8px',
    xl: '12px',
    full: '9999px',
  },
  transition: {
    fast: '150ms ease',
    normal: '200ms ease',
    slow: '300ms ease',
  },
  touchTarget: {
    minimum: '44px',
    comfortable: '48px',
  },
};
