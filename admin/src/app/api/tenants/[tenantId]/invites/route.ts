import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { inviteMember, listInvites, type ActorContext } from '@/lib/team';
import { hasMinimumRole, isTenantRole } from '@/lib/permissions';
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

    let actor: ActorContext = { userId: session.user.id, role: 'OWNER', isSuperAdmin: true };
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
      actor = { userId: session.user.id, role: membership.role, isSuperAdmin: false };
    }

    const body = await request.json();
    const { email, role, environmentAccess } = body;

    if (!email || !role) {
      return NextResponse.json(
        { error: 'Email and role are required' },
        { status: 400 }
      );
    }
    if (!isTenantRole(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }

    const invite = await inviteMember(tenantId, actor, {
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
      if (
        error.message.includes('Cannot grant') ||
        error.message.includes('Only owners') ||
        error.message.includes('Invalid role') ||
        error.message.includes('Environment does not belong') ||
        error.message.includes('valid email')
      ) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
