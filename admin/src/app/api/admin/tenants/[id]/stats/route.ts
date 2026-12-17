import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify user is super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    if (!user?.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;

    // Check tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // Get counts
    const [memberCount, environmentCount, apiKeyCount, inviteCount] =
      await Promise.all([
        prisma.tenantMember.count({ where: { tenantId: id } }),
        prisma.environment.count({ where: { tenantId: id } }),
        prisma.apiKey.count({
          where: {
            environment: { tenantId: id },
          },
        }),
        prisma.invite.count({
          where: {
            tenantId: id,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
        }),
      ]);

    return NextResponse.json({
      stats: {
        members: memberCount,
        environments: environmentCount,
        apiKeys: apiKeyCount,
        pendingInvites: inviteCount,
        // Content stats would come from CMS API
        // pages: 0,
        // posts: 0,
        // collections: 0,
        // media: 0,
      },
    });
  } catch (error) {
    console.error('Error fetching tenant stats:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
