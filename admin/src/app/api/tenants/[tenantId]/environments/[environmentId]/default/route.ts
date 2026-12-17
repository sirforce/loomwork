import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import { hasMinimumRole } from '@/lib/permissions';
import { setDefaultEnvironment } from '@/lib/environment';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; environmentId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Spec 058: the read-only demo visitor never opens this area
    const refused = await refuseDemoVisitor(session.user.id, 'environments');
    if (refused) return refused;

    const { tenantId, environmentId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or owner)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership || !hasMinimumRole(membership.role, 'OWNER')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const environment = await setDefaultEnvironment(tenantId, environmentId);

    await recordAudit({
      action: 'structure.environment.default_changed',
      category: 'ADMIN',
      resourceType: 'environment',
      resourceId: environmentId,
      resourceName: environment?.name,
      tenantId,
      environmentId,
    });

    return NextResponse.json({ environment });
  } catch (error) {
    console.error('Error setting default environment:', error);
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
