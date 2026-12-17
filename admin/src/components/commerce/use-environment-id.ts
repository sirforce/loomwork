'use client';

import { useOptionalTenant } from '@/lib/tenant-context';

/** The active environment's id, so commerce screens reload when it changes; undefined outside a TenantProvider. */
export function useEnvironmentId(): string | undefined {
  return useOptionalTenant()?.currentEnvironment?.id;
}
