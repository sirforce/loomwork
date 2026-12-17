import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from '@/lib/auth-server';
import { setApiKey } from '@/lib/api-key-rotation';
import { logAuditEvent } from '@/lib/audit';

// PUT /api/admin/keys/set
// Platform admin only - set an explicit key value
export async function PUT(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Platform admin only
  if (!session.user.isSuperAdmin) {
    return NextResponse.json(
      { error: 'This action requires platform administrator privileges' },
      { status: 403 }
    );
  }

  const body = await request.json();
  const {
    tenant_id,
    environment_id,
    type,
    key,
    name,
    replace_existing = false,
    reason,
  } = body;

  // Validate required fields
  if (!tenant_id || !environment_id || !type || !key || !reason) {
    return NextResponse.json(
      { error: 'Missing required fields: tenant_id, environment_id, type, key, reason' },
      { status: 400 }
    );
  }

  if (!['read', 'write', 'READ', 'WRITE'].includes(type)) {
    return NextResponse.json(
      { error: 'Invalid key type. Must be READ or WRITE' },
      { status: 400 }
    );
  }

  const keyType = type.toUpperCase() as 'READ' | 'WRITE';

  try {
    const result = await setApiKey({
      tenantId: tenant_id,
      environmentId: environment_id,
      type: keyType,
      key,
      name,
      reason,
      createdById: session.user.id,
      replaceExisting: replace_existing,
    });

    // Log audit event
    await logAuditEvent({
      action: result.replacedKeyId ? 'key.replaced_by_admin' : 'key.set_by_admin',
      category: 'ADMIN',
      actorId: session.user.id,
      actorEmail: session.user.email,
      resourceType: 'api_key',
      resourceId: result.id,
      tenantId: tenant_id,
      environmentId: environment_id,
      metadata: {
        keyType,
        keyPrefix: result.keyPrefix,
        reason,
        replacedKeyId: result.replacedKeyId,
      },
    });

    return NextResponse.json({
      data: {
        id: result.id,
        name: result.name,
        prefix: result.keyPrefix,
        type: result.type.toLowerCase(),
        role: 'primary', // Keys set by admin are always primary
        status: 'active', // Keys set by admin are always active
        tenantId: tenant_id,
        environmentId: environment_id,
        createdAt: result.createdAt,
        replacedKeyId: result.replacedKeyId,
      },
      warning: 'This key was set by platform admin. Ensure the key value is stored securely.',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to set key';

    // Determine status code based on error
    if (message.includes('already exists')) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (message.includes('Invalid key format') || message.includes('prefix')) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message.includes('not found')) {
      return NextResponse.json({ error: message }, { status: 404 });
    }

    return NextResponse.json({ error: message }, { status: 400 });
  }
}
