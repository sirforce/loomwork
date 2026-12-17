'use client';

import { useEffect, useRef } from 'react';
import { enhanceNav } from '@/lib/loomwork/nav';

/** Runs the header's responsive menu (shared core `nav.ts`) on the server-rendered header it sits in. */
export function NavEnhancer() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const header = ref.current?.closest<HTMLElement>('[data-lw-nav]');
    return header ? enhanceNav(header) : undefined;
  }, []);
  return <span ref={ref} hidden />;
}
