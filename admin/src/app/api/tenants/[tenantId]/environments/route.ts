import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import { hasMinimumRole } from '@/lib/permissions';
import { listEnvironments, createEnvironment } from '@/lib/environment';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access to this tenant (super admin or member)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const environments = await listEnvironments(tenantId);

    return NextResponse.json({
      environments: environments.map((env) => ({
        id: env.id,
        name: env.name,
        slug: env.slug,
        type: env.type,
        color: env.color,
        isDefault: env.isDefault,
        createdAt: env.createdAt,
        apiKeyCount: env._count.apiKeys,
      })),
    });
  } catch (error) {
    console.error('Error fetching environments:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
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

    const { tenantId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has owner/admin access to this tenant (super admin or owner)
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

    const body = await request.json();
    const { name, slug, type, color, createDefaultKeys } = body;

    if (!name || !slug || !type) {
      return NextResponse.json(
        { error: 'Name, slug, and type are required' },
        { status: 400 }
      );
    }

    // Validate slug
    if (!/^[a-z0-9-]+$/.test(slug)) {
      return NextResponse.json(
        { error: 'Slug must contain only lowercase letters, numbers, and hyphens' },
        { status: 400 }
      );
    }

    // Validate type
    if (!['DEVELOPMENT', 'STAGING', 'PRODUCTION'].includes(type)) {
      return NextResponse.json(
        { error: 'Invalid environment type' },
        { status: 400 }
      );
    }

    const environment = await createEnvironment(tenantId, {
      name,
      slug,
      type,
      color,
      createDefaultKeys,
    });

    await recordAudit({
      action: 'structure.environment.created',
      category: 'ADMIN',
      resourceType: 'environment',
      resourceId: environment.id,
      resourceName: environment.name,
      tenantId,
      environmentId: environment.id,
      metadata: { type, createDefaultKeys: !!createDefaultKeys },
    });

    return NextResponse.json({ environment }, { status: 201 });
  } catch (error) {
    console.error('Error creating environment:', error);
    if (error instanceof Error) {
      if (error.message.includes('already exists')) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
