/**
 * Which tenant an environment belongs to (spec 064 §7.3). The Admin UI says so on the requests it makes for an
 * environment (`X-Loomwork-Tenant`), signed with the secret it shares with the API (`PROVISIONING_SECRET`), and
 * the API remembers it on the organization. A restore can then tell another environment of the same tenant from
 * another tenant's: only between siblings can anything that belongs to an environment be carried over.
 *
 * Signature: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "tenant:<t>:<tenant id>:<environment id>">`, five minutes.
 * Binding the environment in means a header taken from one environment says nothing about another. As with the
 * actor header, an unsigned value is believed only outside production.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { prisma } from '../../shared/database/client.js';

export const TENANT_HEADER = 'x-loomwork-tenant';
export const TENANT_SIGNATURE_HEADER = 'x-loomwork-tenant-signature';
const MAX_AGE_MS = 5 * 60 * 1000;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

const mac = (tenantId: string, environmentId: string, t: number, secret: string) =>
  createHmac('sha256', secret).update(`tenant:${t}:${tenantId}:${environmentId}`).digest('hex');

export function signTenant(tenantId: string, environmentId: string, secret: string, now: number = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${mac(tenantId, environmentId, t, secret)}`;
}

export function verifyTenantSignature(tenantId: string, environmentId: string, signature: string | undefined, secret: string | undefined, now: number = Date.now()): boolean {
  if (!secret || !signature) return false;
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(signature.trim());
  if (!m) return false;
  const t = Number(m[1]);
  if (Math.abs(now - t * 1000) > MAX_AGE_MS) return false;
  const expected = Buffer.from(mac(tenantId, environmentId, t, secret), 'hex');
  const given = Buffer.from(m[2]!, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The tenant a request may be believed to speak for, for this environment. Undefined otherwise. */
export function namedTenant(request: FastifyRequest, environmentId: string | null | undefined, env: Record<string, string | undefined> = process.env): string | undefined {
  const value = first(request.headers?.[TENANT_HEADER])?.trim();
  if (!value || !ID.test(value) || !environmentId) return undefined;
  const signature = first(request.headers?.[TENANT_SIGNATURE_HEADER]);
  if (signature !== undefined) return verifyTenantSignature(value, environmentId, signature, env.PROVISIONING_SECRET) ? value : undefined;
  return env.NODE_ENV === 'production' ? undefined : value;
}

/** Remember the tenant the request vouches for, when it differs from what is stored. Never fails a request. */
export async function rememberTenant(request: FastifyRequest): Promise<void> {
  try {
    const organizationId = request.user?.organizationId;
    if (!organizationId || !first(request.headers?.[TENANT_HEADER])) return;
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true, tenantExternalId: true } });
    const tenantId = namedTenant(request, org?.externalId);
    if (!org || !tenantId || org.tenantExternalId === tenantId) return;
    await prisma.organization.update({ where: { id: organizationId }, data: { tenantExternalId: tenantId } });
  } catch {
    // Knowing the tenant only widens what a restore may offer; not knowing it is the safe side
  }
}
