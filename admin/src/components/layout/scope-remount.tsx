'use client';

import { Fragment, type ReactNode } from 'react';

/**
 * Remounts the page content when the active tenant or environment changes, so every page loads its data again
 * for the new scope. Pages fetch in effects that run once on mount; without this they kept showing the previous
 * environment's data until a full reload.
 */
export function ScopeRemount({
  tenantId,
  environmentId,
  children,
}: {
  tenantId: string | null | undefined;
  environmentId: string | null | undefined;
  children: ReactNode;
}) {
  return <Fragment key={`${tenantId ?? '-'}:${environmentId ?? '-'}`}>{children}</Fragment>;
}
