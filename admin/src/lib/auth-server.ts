import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from './auth';
import { prisma } from './db';
import { getEffectiveRole } from './permissions';
import type { SessionContext, TenantRole } from '@/types';

/**
 * Get the current session from server components
 */
export async function getServerSession() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  return session;
}

/**
 * Require authentication - redirects to login if not authenticated
 */
export async function requireAuth() {
  const session = await getServerSession();

  if (!session) {
    redirect('/login');
  }

  return session;
}

/**
 * Require super admin - redirects if not super admin
 */
export async function requireSuperAdmin() {
  const session = await requireAuth();

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { isSuperAdmin: true },
  });

  if (!user?.isSuperAdmin) {
    redirect('/dashboard');
  }

  return session;
}

/**
 * Get full session context with tenant/environment info
 */
export async function getSessionContext(): Promise<SessionContext | null> {
  const session = await getServerSession();

  if (!session) {
    return null;
  }

  // Get user with memberships
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      isSuperAdmin: true,
    },
  });

  if (!user) {
    return null;
  }

  // Get session's active tenant and environment
  // This session's own selection, not that of the person's newest session: two-factor sign-in (spec 069) is
  // judged for the tenant this session is in, and the page must show that one
  const sessionId = (session as { session?: { id?: string } }).session?.id;
  const sessionRecord = await prisma.session.findFirst({
    where: sessionId ? { id: sessionId, userId: session.user.id } : { userId: session.user.id },
    orderBy: { createdAt: 'desc' },
    include: {
      tenant: true,
      environment: true,
    },
  });

  let role: TenantRole | null = null;

  if (sessionRecord?.tenant && sessionRecord?.environment) {
    role = await getEffectiveRole(
      user.id,
      sessionRecord.tenant.id,
      sessionRecord.environment.id
    );
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
      isSuperAdmin: user.isSuperAdmin,
    },
    activeTenant: sessionRecord?.tenant
      ? {
          id: sessionRecord.tenant.id,
          name: sessionRecord.tenant.name,
          slug: sessionRecord.tenant.slug,
        }
      : null,
    activeEnvironment: sessionRecord?.environment
      ? {
          id: sessionRecord.environment.id,
          name: sessionRecord.environment.name,
          slug: sessionRecord.environment.slug,
          type: sessionRecord.environment.type,
          color: sessionRecord.environment.color,
        }
      : null,
    role,
  };
}

/**
 * Require an active tenant - redirects to tenant selection if none
 */
export async function requireTenant() {
  const context = await getSessionContext();

  if (!context) {
    redirect('/login');
  }

  if (!context.activeTenant) {
    redirect('/select-tenant');
  }

  return context;
}

/**
 * Require minimum role for current tenant/environment
 */
export async function requireRole(minimumRole: TenantRole) {
  const context = await requireTenant();

  const roleHierarchy: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];
  const userRoleIndex = context.role ? roleHierarchy.indexOf(context.role) : -1;
  const requiredRoleIndex = roleHierarchy.indexOf(minimumRole);

  if (userRoleIndex < requiredRoleIndex) {
    redirect('/dashboard?error=insufficient_permissions');
  }

  return context;
}
