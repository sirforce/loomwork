import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { createTenantBackup, listBackups } from '@/lib/backup';
import { recordAudit } from '@/lib/audit';
import { backupAccessDenied } from '@/lib/backup/access';

interface RouteParams {
  params: Promise<{
    tenantId: string;
  }>;
}

/**
 * GET /api/tenants/:tenantId/backups
 * List backups for a tenant (requires OWNER role or super admin)
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId } = await params;

    // Owners (and admins where allowed) or super admins; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER'], 'Only tenant owners can access backups');
    if (denied) return denied;

    const backups = await listBackups({
      level: 'TENANT',
      tenantId,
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
 * POST /api/tenants/:tenantId/backups
 * Create a new tenant backup (requires OWNER role or super admin)
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId } = await params;

    // Owners (and admins where allowed) or super admins; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER'], 'Only tenant owners can create backups');
    if (denied) return denied;

    const body = await request.json().catch(() => ({}));
    const options = {
      includeMedia: body.includeMedia || false,
      includeAuditLogs: body.includeAuditLogs || false,
      mediaStorageType: body.mediaStorageType || 'urls-only',
    } as const;

    const result = await createTenantBackup(tenantId, session.user.id, options);

    await recordAudit({
      action: 'data.tenant_backup.created',
      category: 'SYSTEM',
      resourceType: 'backup',
      resourceId: result.id,
      resourceName: result.filename,
      tenantId,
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
