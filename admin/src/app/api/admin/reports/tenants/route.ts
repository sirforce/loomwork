import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getTenantReport, exportToCSV, exportToJSON } from '@/lib/reports';

/**
 * GET /api/admin/reports/tenants
 * Returns tenant statistics with optional environment breakdown
 * Requires super admin access
 *
 * Query params:
 * - period: '7d' | '30d' | '90d' (optional)
 * - expand: 'true' to include environment breakdown
 * - format: 'csv' | 'json' for export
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
    const period = searchParams.get('period') || undefined;
    const expand = searchParams.get('expand') === 'true';
    const format = searchParams.get('format');

    const report = await getTenantReport({ expand, period });

    // Handle export formats
    if (format === 'csv') {
      const csv = exportToCSV(report);
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv',
          'Content-Disposition': `attachment; filename="tenant-report-${new Date().toISOString().split('T')[0]}.csv"`,
        },
      });
    }

    if (format === 'json') {
      const json = exportToJSON(report);
      return new NextResponse(json, {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="tenant-report-${new Date().toISOString().split('T')[0]}.json"`,
        },
      });
    }

    return NextResponse.json({
      ...report,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to get tenant report:', error);
    return NextResponse.json(
      { error: 'Failed to get tenant report' },
      { status: 500 }
    );
  }
}
