import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { updateMember, removeMember } from '@/lib/team';
import { hasMinimumRole } from '@/lib/permissions';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; memberId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Spec 058: the read-only demo visitor never opens this area
    const refused = await refuseDemoVisitor(session.user.id, 'team');
    if (refused) return refused;

    const { tenantId, memberId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or admin+)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership || !hasMinimumRole(membership.role, 'ADMIN')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const body = await request.json();
    const { role, environmentAccess } = body;

    const updated = await updateMember(
      tenantId,
      memberId,
      { role, environmentAccess },
      session.user.id
    );

    await recordAudit({
      action: 'people.member.updated',
      category: 'ADMIN',
      resourceType: 'member',
      resourceId: memberId,
      tenantId,
      metadata: { ...(role && { role }), environmentAccessChanged: environmentAccess !== undefined },
    });

    return NextResponse.json({ member: updated });
  } catch (error) {
    console.error('Error updating member:', error);
    if (error instanceof Error) {
      if (error.message.includes('not found')) {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (
        error.message.includes('Cannot change') ||
        error.message.includes('Cannot demote')
      ) {
        return NextResponse.json({ error: error.message }, { status: 403 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; memberId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Spec 058: the read-only demo visitor never opens this area
    const refused = await refuseDemoVisitor(session.user.id, 'team');
    if (refused) return refused;

    const { tenantId, memberId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or admin+)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership || !hasMinimumRole(membership.role, 'ADMIN')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    await removeMember(tenantId, memberId, session.user.id);

    await recordAudit({
      action: 'people.member.removed',
      category: 'ADMIN',
      resourceType: 'member',
      resourceId: memberId,
      tenantId,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error removing member:', error);
    if (error instanceof Error) {
      if (error.message.includes('not found')) {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (
        error.message.includes('Cannot remove') ||
        error.message.includes('Cannot remove yourself')
      ) {
        return NextResponse.json({ error: error.message }, { status: 403 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
