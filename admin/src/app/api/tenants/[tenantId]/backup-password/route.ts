import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { backupKeyInfo, clearTenantBackupPassword, setTenantBackupPassword, tenantBackupKey } from '@/lib/backup/backup-key';

interface Params {
  params: Promise<{ tenantId: string }>;
}

async function actorFor(userId: string, email: string | null | undefined) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  return { userId, email, isSuperAdmin: user?.isSuperAdmin === true };
}

/**
 * GET /api/tenants/:tenantId/backup-password
 * Whether a backup password is set (spec 064 §8): its hint, the key's fingerprint and when. Owners and super admins.
 */
export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const actor = await actorFor(session.user.id, session.user.email);
    if (!actor.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({ where: { tenantId, userId: session.user.id }, select: { role: true } });
      if (membership?.role !== 'OWNER') return NextResponse.json({ error: 'Only owners and super admins can see the backup password setting' }, { status: 403 });
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    return NextResponse.json({ key: backupKeyInfo(tenantBackupKey(tenant.settings)) });
  } catch (error) {
    console.error('Error reading the backup password setting:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * PUT /api/tenants/:tenantId/backup-password
 * Body: { password, confirm, hint? }. The password is passed to the API once to derive the key and kept nowhere:
 * not stored, not logged, not in the audit log.
 */
export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const body = (await request.json().catch(() => ({}))) as { password?: unknown; confirm?: unknown; hint?: unknown };
    const result = await setTenantBackupPassword({ tenantId, password: body.password, confirm: body.confirm, hint: body.hint, actor: await actorFor(session.user.id, session.user.email) });

    if (!result.ok) {
      if (result.status === 403) {
        await recordAudit({ action: 'settings.backup_password.update_denied', category: 'ADMIN', outcome: 'DENIED', resourceType: 'tenant', resourceId: tenantId, tenantId });
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    await recordAudit({
      action: 'settings.backup_password.set',
      category: 'ADMIN',
      resourceType: 'tenant',
      resourceId: tenantId,
      tenantId,
      metadata: { fingerprint: result.key?.fingerprint, hasHint: !!result.key?.hint, syncedEnvironments: result.synced.length, failedEnvironments: result.failed },
    });
    return NextResponse.json({ key: result.key, synced: result.synced, failed: result.failed });
  } catch (error) {
    console.error('Error setting the backup password:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** DELETE /api/tenants/:tenantId/backup-password: nightly backups stop holding personal data and secrets. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const result = await clearTenantBackupPassword({ tenantId, actor: await actorFor(session.user.id, session.user.email) });
    if (!result.ok) {
      if (result.status === 403) {
        await recordAudit({ action: 'settings.backup_password.update_denied', category: 'ADMIN', outcome: 'DENIED', resourceType: 'tenant', resourceId: tenantId, tenantId });
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    await recordAudit({
      action: 'settings.backup_password.removed',
      category: 'ADMIN',
      resourceType: 'tenant',
      resourceId: tenantId,
      tenantId,
      metadata: { syncedEnvironments: result.synced.length, failedEnvironments: result.failed },
    });
    return NextResponse.json({ key: null, synced: result.synced, failed: result.failed });
  } catch (error) {
    console.error('Error removing the backup password:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
