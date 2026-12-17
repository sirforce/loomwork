import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { rotateApiKey } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
    keyId: string;
  }>;
}

// POST /api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/rotate
// Rotate keys - promote secondary to primary
export async function POST(request: NextRequest, { params }: RouteParams) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Spec 058: the read-only demo visitor never opens this area
  const refused = await refuseDemoVisitor(session.user.id, 'api-keys');
  if (refused) return refused;

  const { tenantId, environmentId, keyId } = await params;

  // Verify user has access
  const member = await prisma.tenantMember.findFirst({
    where: {
      tenantId,
      userId: session.user.id,
      role: { in: ['OWNER', 'ADMIN'] },
    },
  });

  if (!member && !session.user.isSuperAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Verify key belongs to this environment
  const primaryKey = await prisma.apiKey.findFirst({
    where: {
      id: keyId,
      environmentId,
    },
  });

  if (!primaryKey) {
    return NextResponse.json({ error: 'Key not found' }, { status: 404 });
  }

  const body = await request.json();
  const { revoke_old_immediately = false, old_key_grace_hours = 24 } = body;

  try {
    const result = await rotateApiKey(keyId, {
      graceHours: revoke_old_immediately ? 0 : old_key_grace_hours,
      rotatedById: session.user.id,
    });

    // Log audit event
    await logAuditEvent({
      action: 'key.rotated',
      category: 'ADMIN',
      actorId: session.user.id,
      actorEmail: session.user.email,
      resourceType: 'api_key',
      resourceId: result.newPrimary.id,
      tenantId,
      environmentId,
      metadata: {
        oldPrimaryId: result.oldPrimary.id,
        newPrimaryId: result.newPrimary.id,
        revokeImmediately: revoke_old_immediately,
        graceHours: old_key_grace_hours,
      },
    });

    return NextResponse.json({
      data: {
        new_primary: {
          id: result.newPrimary.id,
          role: result.newPrimary.role.toLowerCase(),
          status: result.newPrimary.status.toLowerCase(),
        },
        old_primary: {
          id: result.oldPrimary.id,
          status: result.oldPrimary.status.toLowerCase(),
          valid_until: result.oldPrimary.validUntil,
        },
      },
      message: revoke_old_immediately
        ? 'Rotation complete. Old key has been revoked.'
        : `Rotation complete. Old key valid for ${old_key_grace_hours} more hours.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to rotate keys';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
