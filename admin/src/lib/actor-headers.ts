/**
 * Headers that tell the CMS API who is acting (spec 056): `X-Loomwork-Actor` with the signed-in user's email,
 * and `X-Loomwork-Actor-Signature`, an HMAC of that name made with the secret the Admin UI shares with the API
 * (`PROVISIONING_SECRET`). The API believes a named person only with a valid signature, so holding a write key
 * is not enough to put someone else's name in the audit log.
 *
 * Signature: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "actor:<t>:<email>">`, valid for five minutes.
 */
import { createHmac } from 'node:crypto';

export function actorHeaders(
  email: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
  now: number = Date.now()
): Record<string, string> {
  const actor = email?.trim();
  if (!actor) return {};
  const secret = env.PROVISIONING_SECRET;
  if (!secret) return { 'X-Loomwork-Actor': actor };
  const t = Math.floor(now / 1000);
  const mac = createHmac('sha256', secret).update(`actor:${t}:${actor}`).digest('hex');
  return { 'X-Loomwork-Actor': actor, 'X-Loomwork-Actor-Signature': `t=${t},v1=${mac}` };
}

/**
 * Headers that tell the CMS API which tenant an environment belongs to (spec 064 §7.3): `X-Loomwork-Tenant` and
 * its signature, an HMAC over the tenant and the environment with `PROVISIONING_SECRET`. The API remembers it,
 * so a restore can tell another environment of the same tenant from another tenant's.
 *
 * Signature: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "tenant:<t>:<tenant id>:<environment id>">`, five minutes.
 */
export function tenantHeaders(
  tenantId: string | null | undefined,
  environmentId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
  now: number = Date.now()
): Record<string, string> {
  if (!tenantId || !environmentId) return {};
  const secret = env.PROVISIONING_SECRET;
  if (!secret) return { 'X-Loomwork-Tenant': tenantId };
  const t = Math.floor(now / 1000);
  const mac = createHmac('sha256', secret).update(`tenant:${t}:${tenantId}:${environmentId}`).digest('hex');
  return { 'X-Loomwork-Tenant': tenantId, 'X-Loomwork-Tenant-Signature': `t=${t},v1=${mac}` };
}
