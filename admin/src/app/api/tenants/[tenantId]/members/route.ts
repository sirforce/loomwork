import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { listMembers, listInvites } from '@/lib/team';
import { prisma } from '@/lib/db';
import { maskTeamForVisitor } from '@/lib/demo-visitor';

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

    const { tenantId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true, isDemoVisitor: true },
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

    // Get members and invites
    const [members, invites] = await Promise.all([
      listMembers(tenantId),
      listInvites(tenantId),
    ]);

    // Spec 058: the demo visitor sees the team masked, without invites
    if (user?.isDemoVisitor) return NextResponse.json(maskTeamForVisitor({ members, invites }));

    return NextResponse.json({ members, invites });
  } catch (error) {
    console.error('Error fetching team members:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
