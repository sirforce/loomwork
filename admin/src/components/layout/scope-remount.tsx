'use client';

import { Fragment, useRef, type ReactNode } from 'react';

/**
 * Remounts the page content when the active tenant or environment changes, so every page loads its data again
 * for the new scope. Pages fetch in effects that run once on mount; without this they kept showing the previous
 * environment's data until a full reload.
 *
 * Only a change from one known scope to another counts. A moment after every page load the layout learns which
 * environment it shows; that is the page's own scope arriving, not a switch. Rebuilding the page then threw away
 * whatever had already been typed or chosen, and loaded everything twice.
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
  const scope = tenantId && environmentId ? `${tenantId}:${environmentId}` : null;
  const known = useRef<string | null>(null);
  const generation = useRef(0);
  if (scope && known.current && scope !== known.current) generation.current += 1;
  if (scope) known.current = scope;
  return <Fragment key={generation.current}>{children}</Fragment>;
}
