import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { createEnvironmentBackup, listBackups } from '@/lib/backup';
import { recordAudit } from '@/lib/audit';
import { backupAccessDenied } from '@/lib/backup/access';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
  }>;
}

/**
 * GET /api/tenants/:tenantId/environments/:environmentId/backups
 * List backups for an environment (requires ADMIN/OWNER role or super admin)
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId, environmentId } = await params;

    // Owners (and admins where allowed) or super admins; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER', 'ADMIN'], 'Only admins and owners can access backups', environmentId);
    if (denied) return denied;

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

    const backups = await listBackups({
      level: 'ENVIRONMENT',
      tenantId,
      environmentId,
    });

    return NextResponse.json({ backups });
  } catch (error) {
    console.error('Failed to list backups:', error);
    return NextResponse.json(
      { error: 'Failed to list backups' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/tenants/:tenantId/environments/:environmentId/backups
 * Create a new environment backup (requires ADMIN/OWNER role or super admin)
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId, environmentId } = await params;

    // Owners (and admins where allowed) or super admins; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER', 'ADMIN'], 'Only admins and owners can create backups', environmentId);
    if (denied) return denied;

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

    const body = await request.json().catch(() => ({}));
    const options = {
      includeMedia: body.includeMedia || false,
      includeAuditLogs: body.includeAuditLogs || false,
      mediaStorageType: body.mediaStorageType || 'urls-only',
    } as const;

    const result = await createEnvironmentBackup(
      tenantId,
      environmentId,
      session.user.id,
      options
    );

    await recordAudit({
      action: 'data.environment_backup.created',
      category: 'SYSTEM',
      resourceType: 'backup',
      resourceId: result.id,
      resourceName: result.filename,
      tenantId,
      environmentId,
      metadata: { ...options },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error('Failed to create backup:', error);
    return NextResponse.json(
      { error: 'Failed to create backup' },
      { status: 500 }
    );
  }
}
