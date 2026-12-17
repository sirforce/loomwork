import { ensureActiveSelection } from '@/lib/active-selection';
import { getProxyKey } from '@/lib/environment-keys';

export type ActiveEnvironmentKey =
  | { apiKey: string; tenantId: string; environmentId: string }
  | { error: string };

/**
 * The active environment of the current session, and that environment's own
 * API key (spec 049: each environment is a separate organization in the CMS API).
 * Used by the server-side proxies; keys never reach the browser.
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

  const apiKey = await getProxyKey(selection.environmentId, isWrite ? 'WRITE' : 'READ');
  if (!apiKey) {
    return {
      error: `The active environment has no active ${isWrite ? 'write' : 'read'} key. Create one under API Keys.`,
    };
  }

  return {
    apiKey,
    tenantId: selection.tenantId,
    environmentId: selection.environmentId,
  };
}
