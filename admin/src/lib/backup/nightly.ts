/**
 * Nightly backups (spec 058 §5) live in the CMS API's private bucket. The Admin
 * lists and restores them through the API with the environment's write key.
 */
import { getProxyKey } from '@/lib/environment-keys';
import { actorHeaders, tenantHeaders } from '@/lib/actor-headers';
import { prisma } from '@/lib/db';

export const NIGHTLY_DATE = /^\d{4}-\d{2}-\d{2}$/;

function apiUrl(): string {
  return (process.env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');
}

export interface NightlyApiResult {
  status: number;
  body: unknown;
}

/** Call /v2/admin/backups/nightly/<path> for the environment; null when it has no write key. */
export async function nightlyApi(
  environmentId: string,
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; actor?: string | null } = {}
): Promise<NightlyApiResult | null> {
  const key = await getProxyKey(environmentId, 'WRITE');
  if (!key) return null;
  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { tenantId: true } }).catch(() => null);
  const res = await fetch(`${apiUrl()}/v2/admin/backups/nightly/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
      ...actorHeaders(options.actor),
      ...tenantHeaders(environment?.tenantId, environmentId),
    },
    ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    cache: 'no-store',
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { error: text.slice(0, 500) };
  }
  return { status: res.status, body };
}
