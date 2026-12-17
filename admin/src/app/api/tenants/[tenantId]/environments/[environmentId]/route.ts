import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import { checkPermission, hasMinimumRole } from '@/lib/permissions';
import {
  getEnvironmentById,
  updateEnvironment,
  deleteEnvironment,
} from '@/lib/environment';
import { recordAudit } from '@/lib/audit';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';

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
    const refused = await refuseDemoVisitor(session.user.id, 'environments');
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
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const environment = await getEnvironmentById(environmentId);

    if (!environment || environment.tenant.id !== tenantId) {
      return NextResponse.json(
        { error: 'Environment not found' },
        { status: 404 }
      );
    }

    // Key names and prefixes are for Owners, Admins and super admins only
    const canSeeKeys = (await checkPermission(session.user.id, tenantId, environmentId, 'ADMIN')).allowed;
    if (!canSeeKeys) {
      const { apiKeys: _apiKeys, ...rest } = environment;
      return NextResponse.json({ environment: rest });
    }
    return NextResponse.json({ environment });
  } catch (error) {
    console.error('Error fetching environment:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
    const refused = await refuseDemoVisitor(session.user.id, 'environments');
    if (refused) return refused;

    const { tenantId, environmentId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or owner)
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

    const environment = await getEnvironmentById(environmentId);

    if (!environment || environment.tenant.id !== tenantId) {
      return NextResponse.json(
        { error: 'Environment not found' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const { name, type, color } = body;

    // Validate type if provided
    if (type && !['DEVELOPMENT', 'STAGING', 'PRODUCTION'].includes(type)) {
      return NextResponse.json(
        { error: 'Invalid environment type' },
        { status: 400 }
      );
    }

    const updated = await updateEnvironment(environmentId, {
      name,
      type,
      color,
    });

    await recordAudit({
      action: 'structure.environment.updated',
      category: 'ADMIN',
      resourceType: 'environment',
      resourceId: environmentId,
      resourceName: updated.name,
      tenantId,
      environmentId,
      metadata: { changedFields: Object.keys(body ?? {}) },
    });

    return NextResponse.json({ environment: updated });
  } catch (error) {
    console.error('Error updating environment:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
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
    const refused = await refuseDemoVisitor(session.user.id, 'environments');
    if (refused) return refused;

    const { tenantId, environmentId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or owner)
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

    await deleteEnvironment(tenantId, environmentId);

    // The environment is gone: point at it by resource id only
    await recordAudit({
      action: 'structure.environment.deleted',
      category: 'ADMIN',
      resourceType: 'environment',
      resourceId: environmentId,
      tenantId,
      environmentId: null,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting environment:', error);
    if (error instanceof Error) {
      if (
        error.message.includes('not found') ||
        error.message.includes('Cannot delete')
      ) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
