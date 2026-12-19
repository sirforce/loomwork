import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';
import { pickEnvironmentForTenantSwitch } from '@/lib/active-selection';
import { sessionToken, tenantEntryResponse } from '@/lib/two-factor/gate';

export async function POST(request: Request) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const sessionId = (session as { session?: { id?: string } }).session?.id;
    if (!sessionId) {
      return NextResponse.json({ error: 'No session' }, { status: 400 });
    }

    const body = await request.json();
    const { tenantId, environmentId } = body;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access to the tenant (super admin or member)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          userId: session.user.id,
          tenantId,
        },
      });

      if (!membership) {
        return NextResponse.json(
          { error: 'You do not have access to this tenant' },
          { status: 403 }
        );
      }
    }

    // Spec 069: a tenant that requires two-factor sign-in is not entered without it
    const twoFactor = await tenantEntryResponse(sessionToken(session), tenantId);
    if (twoFactor) return twoFactor;

    // Verify tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      return NextResponse.json(
        { error: 'Tenant not found' },
        { status: 404 }
      );
    }

    // If environment is specified, verify it belongs to the tenant
    let finalEnvironmentId = environmentId;
    if (environmentId) {
      const environment = await prisma.environment.findUnique({
        where: { id: environmentId },
      });

      if (!environment || environment.tenantId !== tenantId) {
        return NextResponse.json(
          { error: 'Environment not found' },
          { status: 404 }
        );
      }
    } else {
      // Keep the kind of environment the session is in (Production stays Production), else the tenant's default
      const [current, environments] = await Promise.all([
        prisma.session.findUnique({ where: { id: sessionId }, select: { activeEnvironmentId: true } }),
        prisma.environment.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' }, select: { id: true, type: true, isDefault: true } }),
      ]);
      const currentType = current?.activeEnvironmentId
        ? (await prisma.environment.findUnique({ where: { id: current.activeEnvironmentId }, select: { type: true } }))?.type
        : null;
      finalEnvironmentId = pickEnvironmentForTenantSwitch(environments, currentType)?.id ?? null;
    }

    // Update the session with the new tenant/environment
    await prisma.session.update({
      where: { id: sessionId },
      data: {
        activeTenantId: tenantId,
        activeEnvironmentId: finalEnvironmentId,
      },
    });

    await recordAudit({
      action: 'session.tenant_switched',
      category: 'AUTH',
      resourceType: 'tenant',
      resourceId: tenantId,
      resourceName: tenant.name,
      tenantId,
      environmentId: finalEnvironmentId,
    });

    return NextResponse.json({
      success: true,
      tenantId,
      environmentId: finalEnvironmentId,
    });
  } catch (error) {
    console.error('Error switching context:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
