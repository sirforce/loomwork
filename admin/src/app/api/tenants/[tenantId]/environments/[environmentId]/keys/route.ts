import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { prisma } from '@/lib/db';
import { getEnvironmentKeys } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';
import { issueEnvironmentKey } from '@/lib/environment-keys';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
  }>;
}

// GET /api/tenants/[tenantId]/environments/[environmentId]/keys
// List all keys for an environment
export async function GET(_request: NextRequest, { params }: RouteParams) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Spec 058: the read-only demo visitor never opens this area
  const refused = await refuseDemoVisitor(session.user.id, 'api-keys');
  if (refused) return refused;

  const { tenantId, environmentId } = await params;

  // Verify user has access to this tenant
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

  const keys = await getEnvironmentKeys(environmentId);

  return NextResponse.json({
    data: keys.map((key) => ({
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
      primaryKeyId: key.primaryKeyId,
    })),
  });
}

// POST /api/tenants/[tenantId]/environments/[environmentId]/keys
// Create a new primary key
export async function POST(request: NextRequest, { params }: RouteParams) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Spec 058: the read-only demo visitor never opens this area
  const refused = await refuseDemoVisitor(session.user.id, 'api-keys');
  if (refused) return refused;

  const { tenantId, environmentId } = await params;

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

  const body = await request.json();
  const { name, type } = body;

  if (!type || !['READ', 'WRITE'].includes(type.toUpperCase())) {
    return NextResponse.json(
      { error: 'Invalid key type. Must be READ or WRITE' },
      { status: 400 }
    );
  }

  const keyType = type.toUpperCase() as 'READ' | 'WRITE';

  // Check if a primary key of this type already exists
  const existingPrimary = await prisma.apiKey.findFirst({
    where: {
      environmentId,
      type: keyType,
      role: 'PRIMARY',
      status: 'ACTIVE',
    },
  });

  if (existingPrimary) {
    return NextResponse.json(
      { error: `A primary ${type.toLowerCase()} key already exists. Use rotation to replace it.` },
      { status: 409 }
    );
  }

  // Generate the key, store it sealed and register it with the CMS API
  const { key: generatedKey, record: apiKey } = await issueEnvironmentKey({
    environmentId,
    type: keyType,
    name: name || `${keyType} Key`,
    role: 'PRIMARY',
    createdById: session.user.id,
  });

  // Log audit event
  await logAuditEvent({
    action: 'key.created',
    category: 'ADMIN',
    actorId: session.user.id,
    actorEmail: session.user.email,
    resourceType: 'api_key',
    resourceId: apiKey.id,
    tenantId,
    environmentId,
    metadata: {
      keyType,
      keyPrefix: apiKey.keyPrefix,
    },
  });

  return NextResponse.json({
    data: {
      id: apiKey.id,
      name: apiKey.name,
      prefix: apiKey.keyPrefix,
      type: apiKey.type.toLowerCase(),
      role: apiKey.role.toLowerCase(),
      key: generatedKey, // Only returned on creation
      status: apiKey.status.toLowerCase(),
      createdAt: apiKey.createdAt,
    },
    warning: "This is the only time the full key will be displayed. Store it securely.",
  });
}
