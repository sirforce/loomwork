import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { backupAccessDenied } from '@/lib/backup/access';
import { nightlyApi } from '@/lib/backup/nightly';

interface RouteParams {
  params: Promise<{ tenantId: string; environmentId: string }>;
}

/**
 * GET /api/tenants/:tenantId/environments/:environmentId/backups/nightly
 * The environment's nightly backups (spec 058 §5). Tenant owners and super admins.
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { tenantId, environmentId } = await params;
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER'], 'Only tenant owners can access nightly backups', environmentId);
    if (denied) return denied;

    const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { tenantId: true } });
    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
    }

    const result = await nightlyApi(environmentId, 'GET', '', { actor: session.user.email });
    if (!result) return NextResponse.json({ error: 'This environment has no API write key' }, { status: 409 });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Failed to list nightly backups:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Failed to list nightly backups' }, { status: 502 });
  }
}
