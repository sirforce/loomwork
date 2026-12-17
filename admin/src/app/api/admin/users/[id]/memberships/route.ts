import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import type { TenantRole } from '@prisma/client';
import { recordAudit } from '@/lib/audit';

// Add user to a tenant directly (super admin only)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify user is super admin
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    if (!currentUser?.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id: userId } = await params;
    const body = await request.json();
    const { tenantId, role, environmentAccess } = body as {
      tenantId: string;
      role: TenantRole;
      environmentAccess?: Array<{ environmentId: string; role: TenantRole }>;
    };

    if (!tenantId || !role) {
      return NextResponse.json(
        { error: 'tenantId and role are required' },
        { status: 400 }
      );
    }

    // Verify user exists
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Verify tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // Check if membership already exists
    const existingMembership = await prisma.tenantMember.findUnique({
      where: {
        userId_tenantId: {
          userId,
          tenantId,
        },
      },
    });

    if (existingMembership) {
      return NextResponse.json(
        { error: 'User is already a member of this tenant' },
        { status: 409 }
      );
    }

    // Create membership with optional environment access
    const membership = await prisma.tenantMember.create({
      data: {
        userId,
        tenantId,
        role,
        environmentAccess: environmentAccess?.length
          ? {
              create: environmentAccess.map((ea) => ({
                environmentId: ea.environmentId,
                role: ea.role,
              })),
            }
          : undefined,
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        environmentAccess: {
          include: {
            environment: {
              select: {
                id: true,
                name: true,
                slug: true,
                type: true,
                color: true,
              },
            },
          },
        },
      },
    });

    await recordAudit({
      action: 'people.membership.added',
      category: 'ADMIN',
      resourceType: 'membership',
      resourceId: membership.id,
      resourceName: user.email,
      tenantId,
      metadata: { userId, role, superAdmin: true },
    });

    return NextResponse.json({ membership }, { status: 201 });
  } catch (error) {
    console.error('Error adding user to tenant:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
