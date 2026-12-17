import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import type { TenantRole } from '@prisma/client';
import { recordAudit } from '@/lib/audit';

// Update membership (role and environment access)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; membershipId: string }> }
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

    const { id: userId, membershipId } = await params;
    const body = await request.json();
    const { role, environmentAccess } = body as {
      role?: TenantRole;
      environmentAccess?: Array<{ environmentId: string; role: TenantRole }>;
    };

    // Verify membership exists and belongs to this user
    const membership = await prisma.tenantMember.findUnique({
      where: { id: membershipId },
      include: {
        tenant: true,
      },
    });

    if (!membership || membership.userId !== userId) {
      return NextResponse.json(
        { error: 'Membership not found' },
        { status: 404 }
      );
    }

    // Check if this user is the only owner
    if (membership.role === 'OWNER' && role && role !== 'OWNER') {
      const ownerCount = await prisma.tenantMember.count({
        where: {
          tenantId: membership.tenantId,
          role: 'OWNER',
        },
      });

      if (ownerCount <= 1) {
        return NextResponse.json(
          { error: 'Cannot demote the only owner. Transfer ownership first.' },
          { status: 400 }
        );
      }
    }

    // Update membership in a transaction
    const updatedMembership = await prisma.$transaction(async (tx) => {
      // Update role if provided
      if (role) {
        await tx.tenantMember.update({
          where: { id: membershipId },
          data: { role },
        });
      }

      // Update environment access if provided
      if (environmentAccess !== undefined) {
        // Delete existing environment access
        await tx.environmentAccess.deleteMany({
          where: { memberId: membershipId },
        });

        // Create new environment access entries
        if (environmentAccess.length > 0) {
          await tx.environmentAccess.createMany({
            data: environmentAccess.map((ea) => ({
              memberId: membershipId,
              environmentId: ea.environmentId,
              role: ea.role,
            })),
          });
        }
      }

      // Fetch and return updated membership
      return tx.tenantMember.findUnique({
        where: { id: membershipId },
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
    });

    await recordAudit({
      action: 'people.membership.updated',
      category: 'ADMIN',
      resourceType: 'membership',
      resourceId: membershipId,
      tenantId: membership.tenantId,
      metadata: { userId, ...(role && { role }), environmentAccessChanged: environmentAccess !== undefined, superAdmin: true },
    });

    return NextResponse.json({ membership: updatedMembership });
  } catch (error) {
    console.error('Error updating membership:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// Remove user from tenant
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; membershipId: string }> }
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

    const { id: userId, membershipId } = await params;

    // Verify membership exists and belongs to this user
    const membership = await prisma.tenantMember.findUnique({
      where: { id: membershipId },
    });

    if (!membership || membership.userId !== userId) {
      return NextResponse.json(
        { error: 'Membership not found' },
        { status: 404 }
      );
    }

    // Cannot remove an owner (must transfer ownership first)
    if (membership.role === 'OWNER') {
      return NextResponse.json(
        { error: 'Cannot remove an owner. Transfer ownership first.' },
        { status: 400 }
      );
    }

    // Delete membership (cascade will remove environment access)
    await prisma.tenantMember.delete({
      where: { id: membershipId },
    });

    await recordAudit({
      action: 'people.membership.removed',
      category: 'ADMIN',
      resourceType: 'membership',
      resourceId: membershipId,
      tenantId: membership.tenantId,
      metadata: { userId, superAdmin: true },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error removing membership:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
