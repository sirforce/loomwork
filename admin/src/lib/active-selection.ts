/**
 * The active tenant and environment of a session. Right after sign-in a
 * session has none yet; content calls then select a sensible default here
 * instead of failing with "No active environment selected".
 */
import { prisma } from '@/lib/db';

export interface ActiveSelection {
  tenantId: string;
  environmentId: string;
}

type EnvironmentChoice = { id: string; type: string; isDefault: boolean };

/** The tenant's default environment, else Production, else the first one. */
export function pickDefaultEnvironment<E extends EnvironmentChoice>(environments: E[]): E | null {
  return (
    environments.find((e) => e.isDefault) ??
    environments.find((e) => e.type === 'PRODUCTION') ??
    environments[0] ??
    null
  );
}

/**
 * The environment to show after switching tenant: the same kind the person was working in (Production stays
 * Production), else the tenant's default. Someone setting up Production in several tenants otherwise lands in
 * another kind of environment on every switch and saves settings there by mistake.
 */
export function pickEnvironmentForTenantSwitch<E extends EnvironmentChoice>(environments: E[], currentType: string | null | undefined): E | null {
  return (currentType && environments.find((e) => e.type === currentType)) || pickDefaultEnvironment(environments);
}

/** Whether the user may still open this tenant (super admins open them all). */
async function canOpenTenant(userId: string, tenantId: string, isSuperAdmin: boolean): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) return false;
  if (isSuperAdmin) return true;
  const membership = await prisma.tenantMember.findUnique({
    where: { userId_tenantId: { userId, tenantId } },
    select: { id: true },
  });
  return membership !== null;
}

/** The user's first tenant: their first membership, or for a super admin the first tenant. */
async function firstTenantId(userId: string, isSuperAdmin: boolean): Promise<string | null> {
  const membership = await prisma.tenantMember.findFirst({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { tenantId: true },
  });
  if (membership) return membership.tenantId;
  if (!isSuperAdmin) return null;
  const tenant = await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  return tenant?.id ?? null;
}

/**
 * The session's active tenant and environment. When the session has no active
 * environment, selects one (keeping the active tenant when the user can still
 * open it) and persists it to the user's sessions that have none, the same
 * fields the tenant switcher sets. Null when there is nothing to select.
 */
export async function ensureActiveSelection(
  sessionId: string | undefined,
  userId: string
): Promise<ActiveSelection | null> {
  const select = { id: true, activeTenantId: true, activeEnvironmentId: true } as const;
  const record =
    (sessionId && (await prisma.session.findFirst({ where: { id: sessionId, userId }, select }))) ||
    (await prisma.session.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, select }));
  if (!record) return null;

  if (record.activeTenantId && record.activeEnvironmentId) {
    const environment = await prisma.environment.findUnique({
      where: { id: record.activeEnvironmentId },
      select: { id: true, tenantId: true },
    });
    // Environment must belong to the session's tenant; otherwise fall through and re-select
    if (environment && environment.tenantId === record.activeTenantId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
      const isSuperAdmin = user?.isSuperAdmin === true;
      if (await canOpenTenant(userId, environment.tenantId, isSuperAdmin)) {
        return { tenantId: environment.tenantId, environmentId: environment.id };
      }
    }
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  const isSuperAdmin = user?.isSuperAdmin === true;

  let tenantId: string | null = null;
  if (record.activeTenantId && (await canOpenTenant(userId, record.activeTenantId, isSuperAdmin))) {
    tenantId = record.activeTenantId;
  } else {
    tenantId = await firstTenantId(userId, isSuperAdmin);
  }
  if (!tenantId) return null;

  const environments = await prisma.environment.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, type: true, isDefault: true },
  });
  const environment = pickDefaultEnvironment(environments);
  if (!environment) return null;

  // Only the current session: other sign-ins of the same user (or the shared demo visitor) keep their own selection
  if (record.id) {
    await prisma.session.update({
      where: { id: record.id },
      data: { activeTenantId: tenantId, activeEnvironmentId: environment.id },
    });
  }

  return { tenantId, environmentId: environment.id };
}
