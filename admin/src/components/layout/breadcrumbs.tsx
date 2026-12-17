'use client';

import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { ChevronRight, Home } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbsProps {
  items?: BreadcrumbItem[];
  className?: string;
}

/**
 * Auto-generate breadcrumbs from URL path
 */
function useAutoBreadcrumbs(): BreadcrumbItem[] {
  const pathname = usePathname();
  const params = useParams();

  if (!pathname) return [];

  const segments = pathname.split('/').filter(Boolean);
  const items: BreadcrumbItem[] = [];

  // Build breadcrumbs based on path segments
  let currentPath = '';

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    currentPath += `/${segment}`;

    // Skip certain segments or transform them
    if (segment === 't' || segment === 'e') {
      continue;
    }

    // Get the tenant slug
    if (i > 0 && segments[i - 1] === 't') {
      const tenantSlug = segment;
      items.push({
        label: formatLabel(tenantSlug),
        href: `/t/${tenantSlug}`,
      });
      continue;
    }

    // Get the environment slug
    if (i > 0 && segments[i - 1] === 'e') {
      const envSlug = segment;
      const tenantSlug = params.tenantSlug as string;
      items.push({
        label: formatLabel(envSlug),
        href: `/t/${tenantSlug}/e/${envSlug}`,
      });
      continue;
    }

    // Handle content paths
    if (segment === 'content') {
      items.push({
        label: 'Content',
        href: currentPath,
      });
      continue;
    }

    // Handle settings paths
    if (segment === 'settings') {
      items.push({
        label: 'Settings',
        href: currentPath,
      });
      continue;
    }

    // Handle specific content types
    if (segment === 'pages' || segment === 'posts' || segment === 'collections') {
      items.push({
        label: formatLabel(segment),
        href: currentPath,
      });
      continue;
    }

    // Handle the last segment (usually the specific item)
    if (i === segments.length - 1) {
      items.push({
        label: formatLabel(segment),
        // No href for the current page
      });
    } else {
      items.push({
        label: formatLabel(segment),
        href: currentPath,
      });
    }
  }

  return items;
}

/**
 * Format a URL segment into a readable label
 */
function formatLabel(segment: string): string {
  return segment
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function Breadcrumbs({ items: customItems, className }: BreadcrumbsProps) {
  const autoItems = useAutoBreadcrumbs();
  const items = customItems || autoItems;

  if (items.length === 0) {
    return null;
  }

  return (
    <nav
      className={cn(
        'flex items-center gap-1.5 text-sm text-muted-foreground',
        className
      )}
      aria-label="Breadcrumb"
    >
      <Link
        href="/dashboard"
        className="flex items-center hover:text-foreground transition-colors"
      >
        <Home className="h-4 w-4" />
        <span className="sr-only">Dashboard</span>
      </Link>

      {items.map((item, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
          {item.href ? (
            <Link
              href={item.href}
              className="hover:text-foreground transition-colors max-w-[150px] truncate"
            >
              {item.label}
            </Link>
          ) : (
            <span className="text-foreground font-medium max-w-[200px] truncate">
              {item.label}
            </span>
          )}
        </div>
      ))}
    </nav>
  );
}

/**
 * Simple breadcrumb for content pages with explicit items
 */
export function ContentBreadcrumbs({
  tenantSlug,
  tenantName,
  envSlug,
  envName,
  envType,
  contentType,
  contentTypeName,
  itemName,
  className,
}: {
  tenantSlug: string;
  tenantName: string;
  envSlug: string;
  envName: string;
  envType?: string;
  contentType: 'pages' | 'posts' | 'collections' | 'media';
  contentTypeName?: string;
  itemName?: string;
  className?: string;
}) {
  const basePath = `/t/${tenantSlug}/e/${envSlug}`;

  return (
    <nav
      className={cn(
        'flex items-center gap-1.5 text-sm text-muted-foreground',
        className
      )}
      aria-label="Breadcrumb"
    >
      <Link
        href="/dashboard"
        className="flex items-center hover:text-foreground transition-colors"
      >
        <Home className="h-4 w-4" />
      </Link>

      <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
      <Link
        href={`/t/${tenantSlug}`}
        className="hover:text-foreground transition-colors"
      >
        {tenantName}
      </Link>

      <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
      <span className="flex items-center gap-1.5">
        <EnvironmentDot type={envType} />
        <span>{envName}</span>
      </span>

      <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
      <Link
        href={`${basePath}/content/${contentType}`}
        className="hover:text-foreground transition-colors"
      >
        {contentTypeName || formatLabel(contentType)}
      </Link>

      {itemName && (
        <>
          <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
          <span className="text-foreground font-medium max-w-[200px] truncate">
            {itemName}
          </span>
        </>
      )}
    </nav>
  );
}

/**
 * Environment type indicator dot
 */
function EnvironmentDot({ type }: { type?: string }) {
  const color = type
    ? {
        DEVELOPMENT: 'bg-green-500',
        STAGING: 'bg-amber-500',
        PRODUCTION: 'bg-red-500',
      }[type] || 'bg-gray-500'
    : 'bg-gray-500';

  return <span className={cn('w-2 h-2 rounded-full', color)} />;
}
