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

export interface ActingPerson {
  email: string | null | undefined;
  /** Admin UI user id */
  id: string;
  /** The role they hold in the environment the request is for (per-environment override applied) */
  role: 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';
  superAdmin?: boolean;
  /** The environment the request is for: a signature made for one says nothing in another */
  environmentId: string;
}

/**
 * As `actorHeaders`, and also who the person is and what they may do here (spec 051): `X-Loomwork-Actor-Id`,
 * `X-Loomwork-Actor-Role` and, for super admins, `X-Loomwork-Actor-Super`. The signature gains
 * `v2=<hex HMAC-SHA256 of "actor2:<t>:<email>:<id>:<role>:<0|1>:<environment id>">`; `v1` stays for readers that
 * only know the email. The API's workflow, bulk and preview-link routes decide by this role, and refuse a person
 * whose `v2` does not verify. Sent on every proxied request, so the role is always the one checked for it.
 */
export function identityHeaders(
  person: ActingPerson,
  env: Record<string, string | undefined> = process.env,
  now: number = Date.now()
): Record<string, string> {
  const email = person.email?.trim();
  if (!email || !person.id || !person.environmentId) return actorHeaders(email, env, now);
  const superAdmin = person.superAdmin === true;
  const named = {
    'X-Loomwork-Actor': email,
    'X-Loomwork-Actor-Id': person.id,
    'X-Loomwork-Actor-Role': person.role,
    ...(superAdmin && { 'X-Loomwork-Actor-Super': '1' }),
  };
  const secret = env.PROVISIONING_SECRET;
  if (!secret) return named;
  const t = Math.floor(now / 1000);
  const v1 = createHmac('sha256', secret).update(`actor:${t}:${email}`).digest('hex');
  const v2 = createHmac('sha256', secret).update(`actor2:${t}:${email}:${person.id}:${person.role}:${superAdmin ? 1 : 0}:${person.environmentId}`).digest('hex');
  return { ...named, 'X-Loomwork-Actor-Signature': `t=${t},v1=${v1},v2=${v2}` };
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
