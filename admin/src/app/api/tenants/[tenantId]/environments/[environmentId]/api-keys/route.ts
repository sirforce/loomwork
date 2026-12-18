import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { createApiKey, listApiKeys } from '@/lib/api-key';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';
import { refuseUnlessKeyManager } from '@/lib/key-access';

// GET - List API keys for an environment
export async function GET(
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
    const refused = await refuseDemoVisitor(session.user.id, 'api-keys');
    if (refused) return refused;

    const { tenantId, environmentId } = await params;

    // Owners, Admins and super admins, in an environment of this tenant
    const forbidden = await refuseUnlessKeyManager(session.user.id, tenantId, environmentId);
    if (forbidden) return forbidden;

    const keys = await listApiKeys(environmentId);

    return NextResponse.json({ keys });
  } catch (error) {
    console.error('Error listing API keys:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// POST - Create a new API key
export async function POST(
  request: NextRequest,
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
    const refused = await refuseDemoVisitor(session.user.id, 'api-keys');
    if (refused) return refused;

    const { tenantId, environmentId } = await params;

    // Owners, Admins and super admins, in an environment of this tenant
    const forbidden = await refuseUnlessKeyManager(session.user.id, tenantId, environmentId);
    if (forbidden) return forbidden;

    const body = await request.json();
    const { name, type, expiresInDays } = body;

    if (!name || !type) {
      return NextResponse.json(
        { error: 'Name and type are required' },
        { status: 400 }
      );
    }

    if (type !== 'READ' && type !== 'WRITE') {
      return NextResponse.json(
        { error: 'Type must be READ or WRITE' },
        { status: 400 }
      );
    }

    // Calculate expiration date if specified (1–365 whole days)
    let expiresAt: Date | undefined;
    if (expiresInDays !== undefined && expiresInDays !== null && expiresInDays !== '') {
      const days = Number(expiresInDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        return NextResponse.json({ error: 'expiresInDays must be a whole number from 1 to 365' }, { status: 400 });
      }
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + days);
    }

    const result = await createApiKey(
      environmentId,
      name,
      type,
      session.user.id,
      expiresAt
    );

    await recordAudit({
      action: 'keys.api_key.created',
      category: 'API_KEY',
      resourceType: 'api_key',
      resourceId: result.record.id,
      resourceName: name,
      tenantId,
      environmentId,
      metadata: { type, expiresInDays: expiresInDays ?? null },
    });

    // Return the full key - only time it's visible!
    return NextResponse.json({
      key: result.key,
      record: result.record,
    });
  } catch (error) {
    console.error('Error creating API key:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
