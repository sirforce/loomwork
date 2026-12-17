import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';
import { isDemoVisitor } from '@/lib/demo-visitor';
import { recordAudit } from '@/lib/audit';
import { findSample, fetchSamplePackage, importSample, SampleError } from '@/lib/samples';
import { ROLE_MESSAGE, VISITOR_MESSAGE } from '@/lib/samples/access';

export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ tenantId: string; environmentId: string }>;
}

const bodySchema = z.object({
  set: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
  mode: z.enum(['merge', 'replace']),
  dryRun: z.boolean(),
});

/**
 * POST /api/tenants/:tenantId/environments/:environmentId/samples/import
 * Body `{ set, mode: 'merge' | 'replace', dryRun }`. Fetches the sample package (checking its sha256) and sends it
 * to the CMS API's import endpoint for this environment. Returns `{ report }`: what the import did, or (dry run)
 * would do. Admins and owners of the tenant, and super admins; never demo visitors (spec 058 §4).
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { tenantId, environmentId } = await params;
  const raw = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  const action = parsed.success && parsed.data.dryRun ? 'data.sample.dry_run' : 'data.sample.imported';
  const where = { tenantId, environmentId, resourceType: 'sample', category: 'ADMIN' as const };

  if (await isDemoVisitor(session.user.id)) {
    await recordAudit({ ...where, action, outcome: 'DENIED', resourceId: parsed.success ? parsed.data.set : undefined, metadata: { reason: 'demo_visitor' } });
    return NextResponse.json({ error: VISITOR_MESSAGE }, { status: 403 });
  }

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Choose a sample, a mode (merge or replace) and whether this is a dry run.', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }
  const { set, mode, dryRun } = parsed.data;

  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment || environment.tenantId !== tenantId) {
    return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
  }

  const permission = await checkPermission(session.user.id, tenantId, environmentId, 'ADMIN');
  if (!permission.allowed) {
    await recordAudit({ ...where, action, outcome: 'DENIED', resourceId: set, metadata: { mode, dry_run: dryRun, role: permission.role } });
    return NextResponse.json({ error: ROLE_MESSAGE }, { status: 403 });
  }

  try {
    const entry = await findSample(set);
    const bytes = await fetchSamplePackage(entry);
    const report = await importSample({
      bytes,
      tenantId,
      environmentId,
      mode,
      dryRun,
      actorEmail: session.user.email,
    });
    await recordAudit({
      ...where,
      action,
      outcome: 'SUCCESS',
      resourceId: set,
      resourceName: entry.name,
      metadata: {
        mode,
        dry_run: dryRun,
        sha256: entry.sha256,
        counts: {
          created: report.created,
          updated: report.updated,
          skipped: report.skipped,
          deleted: report.deleted,
          warnings: report.warnings?.length ?? 0,
        },
      },
    });
    return NextResponse.json({ report });
  } catch (error) {
    const known = error instanceof SampleError;
    await recordAudit({
      ...where,
      action,
      outcome: 'FAILURE',
      resourceId: set,
      metadata: { mode, dry_run: dryRun, status: known ? error.status : 500 },
    });
    if (known) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Sample import failed:', error);
    return NextResponse.json({ error: 'Loading the sample failed' }, { status: 500 });
  }
}
