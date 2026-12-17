import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { inviteMember, listInvites } from '@/lib/team';
import { hasMinimumRole } from '@/lib/permissions';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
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

    const { tenantId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or tenant member)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const invites = await listInvites(tenantId);

    return NextResponse.json({ invites });
  } catch (error) {
    console.error('Error fetching invites:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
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

    const { tenantId } = await params;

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
    const { email, role, environmentAccess } = body;

    if (!email || !role) {
      return NextResponse.json(
        { error: 'Email and role are required' },
        { status: 400 }
      );
    }

    const invite = await inviteMember(tenantId, session.user.id, {
      email,
      role,
      environmentAccess,
    });

    await recordAudit({
      action: 'people.invite.sent',
      category: 'ADMIN',
      resourceType: 'invite',
      resourceId: invite.id,
      resourceName: email,
      tenantId,
      metadata: { role, environments: Array.isArray(environmentAccess) ? environmentAccess.length : 0, emailDelivery: invite.emailDelivery },
    });

    return NextResponse.json({ invite }, { status: 201 });
  } catch (error) {
    console.error('Error creating invite:', error);
    if (error instanceof Error) {
      if (
        error.message.includes('already a member') ||
        error.message.includes('already pending')
      ) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
