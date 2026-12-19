import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';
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

    const { tenantId } = await request.json();

    if (!tenantId) {
      return NextResponse.json({ error: 'Tenant ID required' }, { status: 400 });
    }

    // Check if user is a super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Get tenant with environments
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        environments: {
          where: { isDefault: true },
          take: 1,
        },
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // Verify user has access (either super admin or has membership)
    let role: string;
    if (user?.isSuperAdmin) {
      role = 'SUPER_ADMIN';
    } else {
      const membership = await prisma.tenantMember.findUnique({
        where: {
          userId_tenantId: {
            userId: session.user.id,
            tenantId,
          },
        },
      });

      if (!membership) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
      role = membership.role;
    }

    // Spec 069: a tenant that requires two-factor sign-in is not entered without it
    const twoFactor = await tenantEntryResponse(sessionToken(session), tenantId);
    if (twoFactor) return twoFactor;

    // Get default environment
    const defaultEnv = tenant.environments[0];

    // Update session with new tenant and default environment
    await prisma.session.update({
      where: { id: sessionId },
      data: {
        activeTenantId: tenantId,
        activeEnvironmentId: defaultEnv?.id || null,
      },
    });

    await recordAudit({
      action: 'session.tenant_switched',
      category: 'AUTH',
      resourceType: 'tenant',
      resourceId: tenant.id,
      resourceName: tenant.name,
      tenantId: tenant.id,
      environmentId: defaultEnv?.id ?? null,
    });

    return NextResponse.json({
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
      environment: defaultEnv
        ? {
            id: defaultEnv.id,
            name: defaultEnv.name,
            slug: defaultEnv.slug,
            type: defaultEnv.type,
          }
        : null,
      role,
    });
  } catch (error) {
    console.error('Error switching tenant:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
