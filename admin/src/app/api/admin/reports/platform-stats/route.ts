import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getPlatformStats } from '@/lib/reports';

/**
 * GET /api/admin/reports/platform-stats
 * Returns platform overview statistics
 * Requires super admin access
 */
export async function GET() {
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

    const stats = await getPlatformStats();

    return NextResponse.json({
      stats,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to get platform stats:', error);
    return NextResponse.json(
      { error: 'Failed to get platform stats' },
      { status: 500 }
    );
  }
}
