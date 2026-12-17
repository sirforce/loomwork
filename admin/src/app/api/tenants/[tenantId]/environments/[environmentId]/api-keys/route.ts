import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { createApiKey, listApiKeys } from '@/lib/api-key';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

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

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or tenant member)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership) {
        return NextResponse.json(
          { error: 'You do not have access to this tenant' },
          { status: 403 }
        );
      }
    }

    // Verify environment belongs to tenant
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
    });

    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json(
        { error: 'Environment not found' },
        { status: 404 }
      );
    }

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

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or owner/admin)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
          role: { in: ['OWNER', 'ADMIN'] },
        },
      });

      if (!membership) {
        return NextResponse.json(
          { error: 'Only owners and admins can create API keys' },
          { status: 403 }
        );
      }
    }

    // Verify environment belongs to tenant
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
    });

    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json(
        { error: 'Environment not found' },
        { status: 404 }
      );
    }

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

    // Calculate expiration date if specified
    let expiresAt: Date | undefined;
    if (expiresInDays && expiresInDays > 0) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiresInDays);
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
