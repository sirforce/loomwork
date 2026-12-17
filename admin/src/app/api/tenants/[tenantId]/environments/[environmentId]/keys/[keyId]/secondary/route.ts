import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { generateSecondaryKey } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
    keyId: string;
  }>;
}

// POST /api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/secondary
// Generate a secondary key for rotation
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
  const { name, grace_period_days = 7 } = body;

  try {
    const secondaryKey = await generateSecondaryKey(keyId, {
      name: name || `${primaryKey.name} (Secondary)`,
      gracePeriodDays: grace_period_days,
      createdById: session.user.id,
    });

    // Log audit event
    await logAuditEvent({
      action: 'key.secondary.generated',
      category: 'ADMIN',
      actorId: session.user.id,
      actorEmail: session.user.email,
      resourceType: 'api_key',
      resourceId: secondaryKey.id,
      tenantId,
      environmentId,
      metadata: {
        primaryKeyId: keyId,
        gracePeriodDays: grace_period_days,
      },
    });

    return NextResponse.json({
      data: {
        id: secondaryKey.id,
        name: secondaryKey.name,
        prefix: secondaryKey.keyPrefix,
        type: secondaryKey.type.toLowerCase(),
        role: secondaryKey.role.toLowerCase(),
        key: secondaryKey.key, // Only returned on creation
        status: secondaryKey.status.toLowerCase(),
        expiresAt: secondaryKey.expiresAt,
        gracePeriodDays: secondaryKey.gracePeriodDays,
        primaryKeyId: keyId,
        createdAt: secondaryKey.createdAt,
      },
      warning: "This is the only time the full key will be displayed. Store it securely.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to generate secondary key';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
