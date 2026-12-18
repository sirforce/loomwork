import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { ensureActiveSelection } from '@/lib/active-selection';
import { getEffectiveRole } from '@/lib/permissions';

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // A fresh session has no active environment yet: select a sensible default
    // (and persist it) so the header and the content calls agree on it
    const selection = await ensureActiveSelection(
      (session as { session?: { id?: string } }).session?.id,
      session.user.id
    );

    // Get user's active session with tenant/environment context
    const userSession = selection
      ? { activeTenantId: selection.tenantId, activeEnvironmentId: selection.environmentId }
      : await prisma.session.findFirst({
          where: { userId: session.user.id },
          orderBy: { createdAt: 'desc' },
          select: {
            activeTenantId: true,
            activeEnvironmentId: true,
          },
        });

    if (!userSession?.activeTenantId) {
      // No active tenant - user needs to select one
      return NextResponse.json({
        tenant: null,
        environment: null,
        role: null,
      });
    }

    // Check if user is a super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Get tenant details
    const tenant = await prisma.tenant.findUnique({
      where: { id: userSession.activeTenantId },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    });

    if (!tenant) {
      // Tenant no longer exists
      return NextResponse.json({
        tenant: null,
        environment: null,
        role: null,
      });
    }

    // Determine role
    let role: string;
    if (user?.isSuperAdmin) {
      role = 'SUPER_ADMIN';
    } else {
      const membership = await prisma.tenantMember.findUnique({
        where: {
          userId_tenantId: {
            userId: session.user.id,
            tenantId: userSession.activeTenantId,
          },
        },
      });

      if (!membership) {
        // User no longer has access to this tenant
        return NextResponse.json({
          tenant: null,
          environment: null,
          role: null,
        });
      }
      // Environment override when set; otherwise the tenant role
      role =
        (userSession.activeEnvironmentId &&
          (await getEffectiveRole(session.user.id, userSession.activeTenantId, userSession.activeEnvironmentId))) ||
        membership.role;
    }

    // Get environment details if set
    let environment = null;
    if (userSession.activeEnvironmentId) {
      const env = await prisma.environment.findFirst({
        where: { id: userSession.activeEnvironmentId, tenantId: userSession.activeTenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          type: true,
          color: true,
        },
      });
      if (env) {
        environment = {
          id: env.id,
          name: env.name,
          slug: env.slug,
          type: env.type,
          color: env.color,
        };
      }
    }

    return NextResponse.json({
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
      environment,
      role,
    });
  } catch (error) {
    console.error('Error fetching session context:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
