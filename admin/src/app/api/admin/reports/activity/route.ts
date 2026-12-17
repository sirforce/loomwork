import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getActivityReport } from '@/lib/reports';

/**
 * GET /api/admin/reports/activity
 * Returns activity statistics with trends
 * Requires super admin access
 *
 * Query params:
 * - period: '7d' | '30d' | '90d' (default: '30d')
 * - groupBy: 'day' | 'week' | 'month' (default: 'day')
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Check if user is super admin
    if (!session.user.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const searchParams = request.nextUrl.searchParams;
    const period = searchParams.get('period') || '30d';
    const groupBy = (searchParams.get('groupBy') || 'day') as 'day' | 'week' | 'month';

    const report = await getActivityReport({ period, groupBy });

    return NextResponse.json({
      ...report,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to get activity report:', error);
    return NextResponse.json(
      { error: 'Failed to get activity report' },
      { status: 500 }
    );
  }
}
