'use client';

import { useEffect } from 'react';
import { startAnalytics } from '@/lib/loomwork/analytics-client';

/**
 * Starts the analytics providers set in the environment (see src/lib/loomwork/analytics.ts). Nothing loads when no
 * provider is configured. Page views on client-side navigations are recorded through the history API.
 */
export function Analytics() {
  useEffect(() => {
    void startAnalytics();
  }, []);
  return null;
}
