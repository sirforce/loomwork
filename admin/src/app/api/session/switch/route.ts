import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';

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
      // Select the default environment for this tenant
      const defaultEnv = await prisma.environment.findFirst({
        where: {
          tenantId,
          isDefault: true,
        },
      });

      if (defaultEnv) {
        finalEnvironmentId = defaultEnv.id;
      } else {
        // Fall back to first environment
        const firstEnv = await prisma.environment.findFirst({
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
        });
        finalEnvironmentId = firstEnv?.id || null;
      }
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
