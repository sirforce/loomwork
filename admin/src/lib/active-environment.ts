import { prisma } from '@/lib/db';
import { ensureActiveSelection } from '@/lib/active-selection';
import { getProxyKey } from '@/lib/environment-keys';

export type ActiveEnvironmentKey =
  | { apiKey: string; tenantId: string; environmentId: string }
  | { error: string };

/**
 * The active environment of the current session, and that environment's own
 * API key (spec 049: each environment is a separate organization in the CMS API).
 * Used by the server-side proxies; keys never reach the browser.
 *
 * The tenant is always taken from the environment row, never from the session's
 * activeTenantId alone: a session whose tenant and environment have drifted
 * (or that holds a foreign environment id) must not apply one tenant's role to
 * another's keys.
 */
export async function getActiveEnvironmentApiKey(
  sessionId: string | undefined,
  userId: string,
  isWrite: boolean = false
): Promise<ActiveEnvironmentKey> {
  // Prefer the current session; right after sign-in it has no environment yet,
  // so a sensible default is selected and persisted (like the tenant switcher)
  const selection = await ensureActiveSelection(sessionId, userId);
  if (!selection) {
    return { error: 'No active environment selected' };
  }

  const environment = await prisma.environment.findUnique({
    where: { id: selection.environmentId },
    select: { id: true, tenantId: true },
  });
  if (!environment) {
    return { error: 'No active environment selected' };
  }

  // Session tenant must match the environment's tenant; otherwise refuse rather
  // than apply a role from one tenant to another tenant's keys
  if (selection.tenantId !== environment.tenantId) {
    return { error: 'Active tenant and environment do not match' };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isSuperAdmin: true },
  });
  if (!user?.isSuperAdmin) {
    const membership = await prisma.tenantMember.findUnique({
      where: { userId_tenantId: { userId, tenantId: environment.tenantId } },
      select: { id: true },
    });
    if (!membership) {
      return { error: 'No access to this environment' };
    }
  }

  const apiKey = await getProxyKey(environment.id, isWrite ? 'WRITE' : 'READ');
  if (!apiKey) {
    return {
      error: `The active environment has no active ${isWrite ? 'write' : 'read'} key. Create one under API Keys.`,
    };
  }

  return {
    apiKey,
    tenantId: environment.tenantId,
    environmentId: environment.id,
  };
}
