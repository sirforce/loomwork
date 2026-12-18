import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { backupAccessDenied } from '@/lib/backup/access';
import { NIGHTLY_DATE, nightlyApi } from '@/lib/backup/nightly';

interface RouteParams {
  params: Promise<{ tenantId: string; environmentId: string; date: string }>;
}

/**
 * GET /api/tenants/:tenantId/environments/:environmentId/backups/nightly/:date/contents
 * Browse a nightly backup item by item for granular restore (spec 064 §7.5): kind, q, state, offset, limit,
 * selectors_only. Changes nothing.
 * Tenant owners and super admins.
 */
const QUERY = ['kind', 'q', 'state', 'offset', 'limit', 'selectors_only'];

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { tenantId, environmentId, date } = await params;
    if (!NIGHTLY_DATE.test(date)) return NextResponse.json({ error: 'Expected a date as YYYY-MM-DD' }, { status: 400 });
    const denied = await backupAccessDenied(session.user.id, tenantId, ['OWNER'], 'Only tenant owners can access nightly backups', environmentId);
    if (denied) return denied;

    const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { tenantId: true } });
    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
    }

    const query = new URLSearchParams();
    for (const key of QUERY) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) query.set(key, value.slice(0, 200));
    }
    const result = await nightlyApi(environmentId, 'GET', `${date}/contents/${query.size ? `?${query}` : ''}`, { actor: session.user.email });
    if (!result) return NextResponse.json({ error: 'This environment has no API write key' }, { status: 409 });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Failed to browse a nightly backup:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Failed to read the nightly backup' }, { status: 502 });
  }
}
