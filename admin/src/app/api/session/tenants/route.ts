import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Check if user is a super admin
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    let tenants: Array<{ id: string; name: string; slug: string; role: string }>;

    if (user?.isSuperAdmin) {
      // Super admins can access all tenants
      const allTenants = await prisma.tenant.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
        },
        orderBy: { name: 'asc' },
      });
      tenants = allTenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        role: 'SUPER_ADMIN',
      }));
    } else {
      // Regular users only see their memberships
      const memberships = await prisma.tenantMember.findMany({
        where: { userId: session.user.id },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
        orderBy: {
          tenant: { name: 'asc' },
        },
      });
      tenants = memberships.map((m) => ({
        id: m.tenant.id,
        name: m.tenant.name,
        slug: m.tenant.slug,
        role: m.role,
      }));
    }

    return NextResponse.json({ tenants });
  } catch (error) {
    console.error('Error fetching tenants:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
