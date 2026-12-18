'use client';

/**
 * Keeps the browser tab title in step with the page, the environment and the tenant (see lib/page-title).
 * It follows navigation and tenant or environment switches, and puts the title back when the framework resets it.
 */
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useTenant } from '@/lib/tenant-context';
import { pageTitle } from '@/lib/page-title';

export function DocumentTitle() {
  const pathname = usePathname();
  const { currentTenant, currentEnvironment } = useTenant();
  const title = pageTitle({ pathname, environment: currentEnvironment?.name, tenant: currentTenant?.name });

  useEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    // Navigation re-renders <title> from the app's metadata: put ours back when that happens
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);

  return null;
}
