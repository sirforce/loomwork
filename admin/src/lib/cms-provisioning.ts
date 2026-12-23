/**
 * Client for the CMS API's internal provisioning routes (spec 049).
 *
 * Every Admin environment is its own organization in the CMS API, identified by
 * the environment id. Keys created in the Admin UI are registered with the API
 * so they work against it directly.
 */

export type TokenType = 'READ' | 'WRITE';

function apiUrl(): string {
  return (process.env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');
}

export function isProvisioningEnabled(): boolean {
  return !!process.env.PROVISIONING_SECRET;
}

async function call(method: string, path: string, body?: unknown, actor?: string): Promise<unknown> {
  const secret = process.env.PROVISIONING_SECRET;
  if (!secret) {
    throw new Error('CMS provisioning is not configured: set PROVISIONING_SECRET for the Admin UI and the API');
  }
  const res = await fetch(`${apiUrl()}/v2/internal${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      // Spec 056: who asked, for the API's audit log
      ...(actor && { 'X-Loomwork-Actor': actor }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text;
    try {
      message = JSON.parse(text).message ?? text;
    } catch {
      // keep raw text
    }
    throw new Error(`CMS provisioning ${method} ${path} failed: ${res.status} ${message}`);
  }
  return text ? JSON.parse(text) : undefined;
}

export async function provisionOrganization(
  environmentId: string,
  org: {
    name: string;
    slug: string;
    /** Spec 058: where the API stores this environment's nightly backups (`<tenant>/<environment>/`) */
    tenant_slug?: string;
    environment_slug?: string;
    /** Spec 078: which tenant the environment belongs to, so its environments can copy and sync between each other */
    tenant_id?: string;
  }
): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}`, org);
}

export async function registerToken(
  environmentId: string,
  token: { token: string; type: TokenType; name: string; expires_at?: string | null }
): Promise<void> {
  await call('POST', `/organizations/${encodeURIComponent(environmentId)}/tokens`, token);
}

export async function revokeToken(environmentId: string, tokenHash: string): Promise<void> {
  await call(
    'DELETE',
    `/organizations/${encodeURIComponent(environmentId)}/tokens/${encodeURIComponent(tokenHash)}`
  );
}

/**
 * Site setting defaults (spec 039). The API sets each value only where the
 * environment has none, so an explicit setting is never overridden.
 */
export async function applySiteDefaults(environmentId: string, defaults: { noindex?: boolean }): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/site-defaults`, defaults);
}

/** Audit retention (spec 056): the API prunes its own audit events by the same setting. */
export async function setAuditRetention(environmentId: string, retention: string, actor?: string): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/audit-retention`, { retention }, actor);
}

/** The public half of a backup password's key pair (spec 064 §8). Nothing in it can decrypt. */
export interface BackupKey {
  public_key: string;
  salt: string;
  n: number;
  r: number;
  p: number;
  hint: string | null;
  fingerprint: string;
  set_at: string;
}

/**
 * Derive the backup key from the password in the API (the password travels with this one request and is kept
 * nowhere), store its public half on the environment, and return that public half.
 */
export async function deriveBackupKey(environmentId: string, password: string, hint: string | null, actor?: string): Promise<BackupKey> {
  const res = (await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/backup-key`, { password, ...(hint && { hint }) }, actor)) as { data: BackupKey };
  return res.data;
}

/** Give another environment of the tenant the same public key. */
export async function pushBackupKey(environmentId: string, key: BackupKey, actor?: string): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/backup-key`, { key }, actor);
}

export async function removeBackupKey(environmentId: string, actor?: string): Promise<void> {
  await call('DELETE', `/organizations/${encodeURIComponent(environmentId)}/backup-key`, undefined, actor);
}

/** How many API audit events of the environment a retention would delete at the next prune. */
export async function previewAuditRetention(environmentId: string, retention: string): Promise<number> {
  const res = (await call(
    'GET',
    `/organizations/${encodeURIComponent(environmentId)}/audit-retention/preview?retention=${encodeURIComponent(retention)}`
  )) as { data?: { count?: number } } | undefined;
  return res?.data?.count ?? 0;
}

/** Personal data retention (spec 058 §3): days before form submissions and test orders are pruned; null keeps them. */
export async function setEnvironmentRetention(
  environmentId: string,
  retention: { form_submissions_days: number | null; test_orders_days: number | null; /** Spec 082: files of responses older than this are removed, the responses stay */ form_uploads_days?: number | null }
): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/retention`, retention);
}

/** Where the environment's form notifications go by default (spec 058 §1). */
export async function setFormsNotifyTo(environmentId: string, email: string | null): Promise<void> {
  await call('PUT', `/organizations/${encodeURIComponent(environmentId)}/forms-settings`, { notify_to: email });
}
