import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { deleteApiKey } from '@/lib/api-key';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';
import { refuseUnlessKeyManager } from '@/lib/key-access';

// DELETE - Revoke an API key
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; environmentId: string; keyId: string }> }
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

    const { tenantId, environmentId, keyId } = await params;

    // Owners, Admins and super admins, in an environment of this tenant
    const forbidden = await refuseUnlessKeyManager(session.user.id, tenantId, environmentId);
    if (forbidden) return forbidden;

    // Verify key exists and belongs to this environment
    const apiKey = await prisma.apiKey.findUnique({
      where: { id: keyId },
    });

    if (!apiKey || apiKey.environmentId !== environmentId) {
      return NextResponse.json(
        { error: 'API key not found' },
        { status: 404 }
      );
    }

    await deleteApiKey(keyId);

    await recordAudit({
      action: 'keys.api_key.revoked',
      category: 'API_KEY',
      resourceType: 'api_key',
      resourceId: keyId,
      resourceName: apiKey.name,
      tenantId,
      environmentId,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error revoking API key:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
