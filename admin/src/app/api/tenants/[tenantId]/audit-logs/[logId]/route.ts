import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { getAuditLogById } from '@/lib/audit';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; logId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId, logId } = await params;

    // Verify user is a member of the tenant (at least admin for audit access)
    const membership = await prisma.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
        role: { in: ['OWNER', 'ADMIN'] },
      },
    });

    if (!membership) {
      return NextResponse.json(
        { error: 'You do not have access to audit logs' },
        { status: 403 }
      );
    }

    const log = await getAuditLogById(logId, tenantId);

    if (!log) {
      return NextResponse.json(
        { error: 'Audit log not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ log });
  } catch (error) {
    console.error('Error fetching audit log:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
