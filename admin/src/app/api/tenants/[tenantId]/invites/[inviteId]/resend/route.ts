import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { resendInvite } from '@/lib/team';
import { hasMinimumRole } from '@/lib/permissions';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

export async function POST(
  _request: NextRequest,
  {
    params,
  }: { params: Promise<{ tenantId: string; inviteId: string }> }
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

    const { tenantId, inviteId } = await params;

    // Verify user has admin access to this tenant
    const membership = await prisma.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
      },
    });

    if (!membership || !hasMinimumRole(membership.role, 'ADMIN')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const invite = await resendInvite(tenantId, inviteId);

    await recordAudit({
      action: 'people.invite.resent',
      category: 'ADMIN',
      resourceType: 'invite',
      resourceId: inviteId,
      resourceName: invite.email,
      tenantId,
      metadata: { emailDelivery: invite.emailDelivery },
    });

    return NextResponse.json({ invite });
  } catch (error) {
    console.error('Error resending invite:', error);
    if (error instanceof Error) {
      if (error.message.includes('not found')) {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
