import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';
import { getUnifiedTimeline, unifiedToCsv, type UnifiedFilters } from '@/lib/audit/unified';

const CATEGORIES = ['AUTH', 'CONTENT', 'MEDIA', 'ADMIN', 'API_KEY', 'WEBHOOK', 'SYSTEM'] as const;
const EXPORT_LIMIT = 10_000;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { tenantId } = await params;

    // Check if user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Verify user has access (super admin or owner/admin)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
          role: { in: ['OWNER', 'ADMIN'] },
        },
      });

      if (!membership) {
        return NextResponse.json(
          { error: 'You do not have access to audit logs' },
          { status: 403 }
        );
      }
    }

    const searchParams = request.nextUrl.searchParams;
    const format = searchParams.get('format');
    const date = (name: string) => {
      const value = searchParams.get(name);
      const parsed = value ? new Date(value) : undefined;
      return parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined;
    };
    const oneOf = <T extends string>(name: string, values: readonly T[]) => {
      const value = searchParams.get(name);
      return values.includes(value as T) ? (value as T) : undefined;
    };

    // Spec 056: one timeline per tenant, Admin entries merged with the environments' API events
    const filters: UnifiedFilters = {
      environmentId: searchParams.get('environmentId') || undefined,
      source: oneOf('source', ['all', 'admin', 'api'] as const),
      category: oneOf('category', CATEGORIES),
      actor: searchParams.get('actor')?.slice(0, 320) || undefined,
      outcome: oneOf('outcome', ['SUCCESS', 'FAILURE', 'DENIED'] as const),
      resourceType: searchParams.get('resourceType')?.slice(0, 100) || undefined,
      startDate: date('startDate'),
      endDate: date('endDate'),
      search: searchParams.get('search')?.slice(0, 200) || undefined,
      before: date('before')?.toISOString(),
      limit: Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 200),
    };

    if (format === 'csv' || format === 'json') {
      const page = await getUnifiedTimeline(tenantId, { ...filters, before: undefined, limit: EXPORT_LIMIT });
      await recordAudit({
        action: 'audit.exported',
        category: 'ADMIN',
        resourceType: 'audit_log',
        resourceId: tenantId,
        tenantId,
        metadata: {
          format,
          count: page.entries.length,
          filters: Object.entries(filters).filter(([k, v]) => v !== undefined && k !== 'limit').map(([k]) => k),
        },
      });
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        return new NextResponse(unifiedToCsv(page.entries), {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="audit-log-${stamp}.csv"`,
          },
        });
      }
      return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), entries: page.entries, apiErrors: page.apiErrors }, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="audit-log-${stamp}.json"`,
        },
      });
    }

    const page = await getUnifiedTimeline(tenantId, filters);
    return NextResponse.json(page);
  } catch (error) {
    console.error('Error fetching audit logs:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
