import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getBackup, deleteBackup } from '@/lib/backup';
import { recordAudit } from '@/lib/audit';
import { backupAccessDenied } from '@/lib/backup/access';

interface RouteParams {
  params: Promise<{
    tenantId: string;
    environmentId: string;
    backupId: string;
  }>;
}

/**
 * GET /api/tenants/:tenantId/environments/:environmentId/backups/:backupId
 * Get backup details (requires ADMIN/OWNER role or super admin)
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId, environmentId, backupId } = await params;

    // Same access as listing and creating backups; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER', 'ADMIN'], 'Only admins and owners can access backups', environmentId);
    if (denied) return denied;

    const backup = await getBackup(backupId);

    if (!backup) {
      return NextResponse.json({ error: 'Backup not found' }, { status: 404 });
    }

    // Verify backup belongs to this tenant/environment
    if (backup.tenantId !== tenantId || backup.environmentId !== environmentId) {
      return NextResponse.json({ error: 'Backup not found' }, { status: 404 });
    }

    return NextResponse.json({ backup });
  } catch (error) {
    console.error('Failed to get backup:', error);
    return NextResponse.json(
      { error: 'Failed to get backup' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/tenants/:tenantId/environments/:environmentId/backups/:backupId
 * Delete a backup (requires ADMIN/OWNER role or super admin)
 */
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId, environmentId, backupId } = await params;

    // Same role check as creating a backup; never the demo visitor (spec 058)
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER', 'ADMIN'], 'Only admins and owners can delete backups', environmentId);
    if (denied) return denied;

    const backup = await getBackup(backupId);

    if (!backup) {
      return NextResponse.json({ error: 'Backup not found' }, { status: 404 });
    }

    // Verify backup belongs to this tenant/environment
    if (backup.tenantId !== tenantId || backup.environmentId !== environmentId) {
      return NextResponse.json({ error: 'Backup not found' }, { status: 404 });
    }

    await deleteBackup(backupId);

    await recordAudit({
      action: 'data.backup.deleted',
      category: 'SYSTEM',
      resourceType: 'backup',
      resourceId: backupId,
      tenantId,
      environmentId,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete backup:', error);
    return NextResponse.json(
      { error: 'Failed to delete backup' },
      { status: 500 }
    );
  }
}
