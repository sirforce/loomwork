'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { clearFormResult, mountFormResult } from '@/lib/loomwork/form-result';

/**
 * Shows a form's ending on the page it was sent to (spec 080 step 2, src/lib/loomwork/form-result.ts). The form
 * keeps the ending in sessionStorage and goes to the page with a full load; this runs once after hydration, and
 * only when an entry is waiting does it fetch the reader, which shows the result at the top of <main> and removes
 * it from storage. Nothing is rendered on the server, so pages stay cacheable. The panel belongs to the page the
 * respondent landed on: a client-side navigation to another page takes it away.
 */
export function FormResult() {
  const pathname = usePathname();
  const landed = useRef(pathname);
  useEffect(() => mountFormResult(), []);
  useEffect(() => {
    if (pathname !== landed.current) clearFormResult();
  }, [pathname]);
  return null;
}
