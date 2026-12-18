import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { acceptInvite, getInviteByToken } from '@/lib/team';
import { recordAudit } from '@/lib/audit';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { token } = await params;

    const member = await acceptInvite(token, session.user.id);

    await recordAudit({
      action: 'people.invite.accepted',
      category: 'ADMIN',
      resourceType: 'member',
      resourceId: member.id,
      tenantId: member.tenantId,
      metadata: { role: member.role },
    });

    return NextResponse.json({ member });
  } catch (error) {
    console.error('Error accepting invite:', error);
    if (error instanceof Error) {
      if (error.message.includes('not found')) {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.message.includes('expired')) {
        return NextResponse.json({ error: error.message }, { status: 410 });
      }
      if (
        error.message.includes('already been accepted') ||
        error.message.includes('does not match')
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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;

    const invite = await getInviteByToken(token);

    if (!invite) {
      return NextResponse.json({ error: 'Invite not found' }, { status: 404 });
    }

    if (invite.expiresAt < new Date()) {
      return NextResponse.json({ error: 'Invite has expired' }, { status: 410 });
    }

    if (invite.acceptedAt) {
      return NextResponse.json(
        { error: 'Invite has already been accepted' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      invite: {
        email: invite.email,
        role: invite.role,
        tenant: invite.tenant
          ? { id: invite.tenant.id, name: invite.tenant.name, slug: invite.tenant.slug }
          : null,
        sender: invite.sender,
        expiresAt: invite.expiresAt,
      },
    });
  } catch (error) {
    console.error('Error fetching invite:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
