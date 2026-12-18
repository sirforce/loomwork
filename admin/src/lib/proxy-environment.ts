/**
 * The proxies' check that a request is for the environment the page shows (see lib/proxy-fetch).
 *
 * - A request naming an environment (X-Loomwork-Environment) other than the session's active one is refused,
 *   reads and writes alike: the page shows another environment than the one the proxy would use.
 * - A write (POST, PUT, PATCH, DELETE) naming none is refused too, so no write can reach an environment the page
 *   didn't name. Reads without it pass: server components, downloads and links can't send headers.
 * - Refusals answer 409 ENVIRONMENT_CHANGED before anything reaches the API, leave the session as it is, and are
 *   recorded as admin.environment_mismatch (DENIED).
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit/record';
import { ENVIRONMENT_CHANGED, ENVIRONMENT_HEADER } from '@/lib/proxy-fetch';

export type EnvironmentMismatch = 'missing' | 'mismatch';

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Why a request must be refused, or null when it may go on. */
export function environmentMismatch(method: string, requested: string | null, activeEnvironmentId: string): EnvironmentMismatch | null {
  const named = requested?.trim() || null;
  if (!named) return READS.has(method.toUpperCase()) ? null : 'missing';
  return named === activeEnvironmentId ? null : 'mismatch';
}

export interface RefusalInput {
  proxy: 'cms' | 'commerce' | 'forms';
  method: string;
  path: string[];
  requested: string | null;
  reason: EnvironmentMismatch;
  active: { tenantId: string; environmentId: string };
}

/** The 409 answer, naming the session's environment now; records the refusal. */
export async function refuseEnvironmentMismatch(input: RefusalInput): Promise<NextResponse> {
  const { proxy, method, path, requested, reason, active } = input;

  let names: { tenant: { id: string; name: string }; environment: { id: string; name: string } } | null = null;
  try {
    const env = await prisma.environment.findUnique({
      where: { id: active.environmentId },
      select: { id: true, name: true, tenant: { select: { id: true, name: true } } },
    });
    if (env?.tenant) names = { tenant: { id: env.tenant.id, name: env.tenant.name }, environment: { id: env.id, name: env.name } };
  } catch {
    // The refusal matters more than the names
  }
  const label = names ? `${names.tenant.name} / ${names.environment.name}` : null;

  const error =
    reason === 'missing'
      ? `This page didn't say which environment it's for, so nothing was saved. Reload to continue${label ? ` in ${label}` : ''}.`
      : `You switched to ${label ?? 'another environment'} in another tab. Reload to continue.`;

  await recordAudit({
    action: 'admin.environment_mismatch',
    category: 'ADMIN',
    outcome: 'DENIED',
    resourceType: 'environment',
    resourceId: active.environmentId,
    ...(label && { resourceName: label }),
    metadata: {
      proxy,
      method,
      path: `/${path.join('/')}`,
      reason,
      ...(requested && { requested_environment: requested.slice(0, 100) }),
    },
  });

  return NextResponse.json({ error, code: ENVIRONMENT_CHANGED, active: names }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
}

/** Null when the request may go on, else the 409 response to return. */
export async function checkProxyEnvironment(
  request: Request,
  method: string,
  proxy: RefusalInput['proxy'],
  path: string[],
  active: { tenantId: string; environmentId: string }
): Promise<NextResponse | null> {
  const requested = request.headers.get(ENVIRONMENT_HEADER);
  const reason = environmentMismatch(method, requested, active.environmentId);
  if (!reason) return null;
  return refuseEnvironmentMismatch({ proxy, method, path, requested, reason, active });
}
