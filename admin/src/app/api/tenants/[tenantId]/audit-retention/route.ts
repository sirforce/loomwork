/**
 * Spec 056: the tenant's audit retention.
 *
 * GET  → the setting, the options, whether the caller may change it, and with
 *        ?preview=<retention> how many entries the next prune would delete.
 * PUT  { retention, confirmName } → owners and super admins; shortening needs
 *        the tenant name typed. Pushed to every environment's API organization.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { AUDIT_RETENTION_OPTIONS, RETENTION_WARNING, isAuditRetention } from '@/lib/audit/retention';
import { previewRetention, updateTenantRetention } from '@/lib/audit/retention-service';

type Params = { params: Promise<{ tenantId: string }> };

async function access(tenantId: string, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  if (user?.isSuperAdmin) return { isSuperAdmin: true, role: 'OWNER' as const };
  const membership = await prisma.tenantMember.findFirst({ where: { tenantId, userId }, select: { role: true } });
  return { isSuperAdmin: false, role: membership?.role ?? null };
}

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;

    const { isSuperAdmin, role } = await access(tenantId, session.user.id);
    if (!isSuperAdmin && role !== 'OWNER' && role !== 'ADMIN') {
      return NextResponse.json({ error: 'You do not have access to audit settings' }, { status: 403 });
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, auditRetention: true } });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

    const previewFor = request.nextUrl.searchParams.get('preview');
    const preview = previewFor && isAuditRetention(previewFor) ? await previewRetention(tenantId, previewFor) : undefined;

    return NextResponse.json({
      retention: tenant.auditRetention,
      tenantName: tenant.name,
      options: AUDIT_RETENTION_OPTIONS,
      warning: RETENTION_WARNING,
      canEdit: isSuperAdmin || role === 'OWNER',
      ...(preview && { preview }),
    });
  } catch (error) {
    console.error('Error reading audit retention:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const body = (await request.json().catch(() => ({}))) as { retention?: unknown; confirmName?: string };

    const { isSuperAdmin } = await access(tenantId, session.user.id);
    const result = await updateTenantRetention({
      tenantId,
      retention: body.retention,
      confirmName: body.confirmName,
      actor: { userId: session.user.id, email: session.user.email, isSuperAdmin },
    });

    if (!result.ok) {
      if (result.status === 403) {
        await recordAudit({
          action: 'settings.audit_retention.update_denied',
          category: 'ADMIN',
          outcome: 'DENIED',
          resourceType: 'tenant',
          resourceId: tenantId,
          tenantId,
        });
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    await recordAudit({
      action: 'settings.audit_retention.updated',
      category: 'ADMIN',
      resourceType: 'tenant',
      resourceId: tenantId,
      tenantId,
      metadata: { from: result.previous, to: result.retention, syncedEnvironments: result.synced.length, failedEnvironments: result.failed },
    });

    return NextResponse.json({ retention: result.retention, synced: result.synced, failed: result.failed });
  } catch (error) {
    console.error('Error updating audit retention:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
