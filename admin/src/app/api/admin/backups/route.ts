import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { createPlatformBackup, listBackups } from '@/lib/backup';
import { recordAudit } from '@/lib/audit';

/**
 * GET /api/admin/backups
 * List platform backups (super admin only)
 */
export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!session.user.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const backups = await listBackups({
      level: 'PLATFORM',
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
 * POST /api/admin/backups
 * Create a platform backup (super admin only)
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!session.user.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const options = {
      includeMedia: body.includeMedia || false,
      includeAuditLogs: body.includeAuditLogs || false,
      mediaStorageType: body.mediaStorageType || 'urls-only',
    } as const;

    const result = await createPlatformBackup(session.user.id, options);

    await recordAudit({
      action: 'data.platform_backup.created',
      category: 'SYSTEM',
      resourceType: 'backup',
      resourceId: result.id,
      resourceName: result.filename,
      tenantId: null,
      metadata: { includeMedia: options.includeMedia, includeAuditLogs: options.includeAuditLogs, mediaStorageType: options.mediaStorageType },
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
