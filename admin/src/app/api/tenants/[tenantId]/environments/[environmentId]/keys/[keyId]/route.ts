import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { revokeApiKey } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
    keyId: string;
  }>;
}

// GET /api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]
// Get a single key's details
export async function GET(_request: NextRequest, { params }: RouteParams) {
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

  const key = await prisma.apiKey.findFirst({
    where: {
      id: keyId,
      environmentId,
    },
    include: {
      createdBy: {
        select: { id: true, email: true, name: true },
      },
      revokedBy: {
        select: { id: true, email: true, name: true },
      },
      primaryKey: {
        select: { id: true, keyPrefix: true, name: true },
      },
      secondaryKeys: {
        where: { status: 'ACTIVE' },
        select: { id: true, keyPrefix: true, name: true, expiresAt: true },
      },
    },
  });

  if (!key) {
    return NextResponse.json({ error: 'Key not found' }, { status: 404 });
  }

  return NextResponse.json({
    data: {
      id: key.id,
      name: key.name,
      prefix: key.keyPrefix,
      type: key.type.toLowerCase(),
      role: key.role.toLowerCase(),
      status: key.status.toLowerCase(),
      lastUsedAt: key.lastUsedAt,
      usageCount: key.usageCount,
      expiresAt: key.expiresAt,
      gracePeriodDays: key.gracePeriodDays,
      createdAt: key.createdAt,
      createdBy: key.createdBy,
      revokedAt: key.revokedAt,
      revokedBy: key.revokedBy,
      revokeReason: key.revokeReason,
      primaryKey: key.primaryKey,
      secondaryKeys: key.secondaryKeys,
    },
  });
}

// DELETE /api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]
// Revoke a key
export async function DELETE(request: NextRequest, { params }: RouteParams) {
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
  const key = await prisma.apiKey.findFirst({
    where: {
      id: keyId,
      environmentId,
    },
  });

  if (!key) {
    return NextResponse.json({ error: 'Key not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const { reason = 'Manually revoked' } = body;

  try {
    const revoked = await revokeApiKey(keyId, {
      reason,
      revokedById: session.user.id,
    });

    // Log audit event
    await logAuditEvent({
      action: 'key.revoked',
      category: 'ADMIN',
      actorId: session.user.id,
      actorEmail: session.user.email,
      resourceType: 'api_key',
      resourceId: keyId,
      tenantId,
      environmentId,
      metadata: {
        keyPrefix: key.keyPrefix,
        reason,
      },
    });

    return NextResponse.json({
      data: {
        id: revoked.id,
        status: revoked.status.toLowerCase(),
        revokedAt: revoked.revokedAt,
        reason: revoked.revokeReason,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to revoke key';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
