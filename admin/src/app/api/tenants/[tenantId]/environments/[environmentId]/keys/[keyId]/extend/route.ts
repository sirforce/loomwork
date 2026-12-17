import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { extendSecondaryKey } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
    keyId: string;
  }>;
}

// POST /api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/extend
// Extend a secondary key's expiration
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
  const key = await prisma.apiKey.findFirst({
    where: {
      id: keyId,
      environmentId,
    },
  });

  if (!key) {
    return NextResponse.json({ error: 'Key not found' }, { status: 404 });
  }

  const body = await request.json();
  const { additional_days = 7 } = body;

  if (additional_days < 1 || additional_days > 90) {
    return NextResponse.json(
      { error: 'Additional days must be between 1 and 90' },
      { status: 400 }
    );
  }

  try {
    const extended = await extendSecondaryKey(keyId, {
      additionalDays: additional_days,
    });

    // Log audit event
    await logAuditEvent({
      action: 'key.extended',
      category: 'ADMIN',
      actorId: session.user.id,
      actorEmail: session.user.email,
      resourceType: 'api_key',
      resourceId: keyId,
      tenantId,
      environmentId,
      metadata: {
        additionalDays: additional_days,
        newExpiresAt: extended.expiresAt,
      },
    });

    return NextResponse.json({
      data: {
        id: extended.id,
        expiresAt: extended.expiresAt,
        extendedByDays: additional_days,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to extend key';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
