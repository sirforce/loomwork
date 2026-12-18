import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { backupAccessDenied } from '@/lib/backup/access';
import { nightlyApi, NIGHTLY_DATE } from '@/lib/backup/nightly';

interface RouteParams {
  params: Promise<{ tenantId: string; environmentId: string; date: string }>;
}

const MODES = new Set(['merge', 'skip_existing', 'replace']);

/**
 * POST /api/tenants/:tenantId/environments/:environmentId/backups/nightly/:date/restore
 * Body: { dryRun?: boolean, mode?: 'merge' | 'skip_existing' | 'replace' } (replace by default).
 * Restores a nightly backup (spec 058 §5). Tenant owners and super admins.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { tenantId, environmentId, date } = await params;
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER'], 'Only tenant owners can restore nightly backups', environmentId);
    if (denied) return denied;
    if (!NIGHTLY_DATE.test(date)) return NextResponse.json({ error: 'Expected a date as YYYY-MM-DD' }, { status: 400 });

    const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { tenantId: true } });
    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
    }

    const input = (await request.json().catch(() => ({}))) as { dryRun?: unknown; mode?: unknown; items?: unknown; password?: unknown; optIn?: unknown };
    // Spec 064 §7.3: choices for a restore from a sibling environment; the API checks them
    const optIn = input.optIn && typeof input.optIn === 'object' && !Array.isArray(input.optIn) ? (input.optIn as Record<string, unknown>) : undefined;
    // Spec 064 §7.5: only picked items; §8: the backup password for the encrypted parts (passed on, never kept or audited)
    const items = Array.isArray(input.items) && input.items.every((i) => typeof i === 'string') ? (input.items as string[]) : undefined;
    if (input.items !== undefined && !items) return NextResponse.json({ error: 'items must be a list of selectors' }, { status: 400 });
    const password = typeof input.password === 'string' && input.password ? input.password : undefined;
    const dryRun = input.dryRun === true;
    if (input.mode !== undefined && !(typeof input.mode === 'string' && MODES.has(input.mode))) {
      return NextResponse.json({ error: 'Unknown restore mode' }, { status: 400 });
    }
    const body = { dry_run: dryRun, ...(typeof input.mode === 'string' && { mode: input.mode }), ...(items && { items }), ...(password && { password }), ...(optIn && { opt_in: optIn }) };

    const result = await nightlyApi(environmentId, 'POST', `${date}/restore/`, { body, actor: session.user.email });
    if (!result) return NextResponse.json({ error: 'This environment has no API write key' }, { status: 409 });

    const ok = result.status >= 200 && result.status < 300;
    await recordAudit({
      action: dryRun ? 'data.nightly_backup.restore_previewed' : 'data.nightly_backup.restored',
      category: 'SYSTEM',
      outcome: ok ? 'SUCCESS' : 'FAILURE',
      resourceType: 'nightly_backup',
      resourceId: date,
      tenantId,
      environmentId,
      metadata: { dryRun, mode: body.mode ?? (items ? 'merge' : 'replace'), status: result.status, ...(items && { picked: items.length }), ...(password && { withPassword: true }), ...(optIn && { choices: Object.keys(optIn) }) },
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Failed to restore nightly backup:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Failed to restore nightly backup' }, { status: 502 });
  }
}
