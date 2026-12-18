import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';

export async function POST(request: Request) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const sessionId = (session as { session?: { id?: string } }).session?.id;
    if (!sessionId) {
      return NextResponse.json({ error: 'No session' }, { status: 400 });
    }

    const { environmentId } = await request.json();

    if (!environmentId) {
      return NextResponse.json({ error: 'Environment ID required' }, { status: 400 });
    }

    // This session only (never every sign-in of the user)
    const sessionRecord = await prisma.session.findFirst({
      where: { id: sessionId, userId: session.user.id },
    });

    if (!sessionRecord?.activeTenantId) {
      return NextResponse.json({ error: 'No active tenant' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    // Membership is rechecked: a removed member must not keep listing or switching environments
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findUnique({
        where: {
          userId_tenantId: { userId: session.user.id, tenantId: sessionRecord.activeTenantId },
        },
        select: { id: true },
      });
      if (!membership) {
        await prisma.session.update({
          where: { id: sessionId },
          data: { activeTenantId: null, activeEnvironmentId: null },
        });
        return NextResponse.json({ error: 'No access to this tenant' }, { status: 403 });
      }
    }

    // Verify environment belongs to active tenant
    const environment = await prisma.environment.findFirst({
      where: {
        id: environmentId,
        tenantId: sessionRecord.activeTenantId,
      },
    });

    if (!environment) {
      return NextResponse.json({ error: 'Invalid environment' }, { status: 400 });
    }

    await prisma.session.update({
      where: { id: sessionId },
      data: {
        activeEnvironmentId: environmentId,
      },
    });

    await recordAudit({
      action: 'session.environment_switched',
      category: 'AUTH',
      resourceType: 'environment',
      resourceId: environment.id,
      resourceName: environment.name,
      tenantId: sessionRecord.activeTenantId,
      environmentId: environment.id,
    });

    return NextResponse.json({
      environment: {
        id: environment.id,
        name: environment.name,
        slug: environment.slug,
        type: environment.type,
        color: environment.color,
      },
    });
  } catch (error) {
    console.error('Error switching environment:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const sessionId = (session as { session?: { id?: string } }).session?.id;
    const sessionRecord = sessionId
      ? await prisma.session.findFirst({ where: { id: sessionId, userId: session.user.id } })
      : await prisma.session.findFirst({ where: { userId: session.user.id }, orderBy: { createdAt: 'desc' } });

    if (!sessionRecord?.activeTenantId) {
      return NextResponse.json({ environments: [] });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findUnique({
        where: {
          userId_tenantId: { userId: session.user.id, tenantId: sessionRecord.activeTenantId },
        },
        select: { id: true },
      });
      if (!membership) {
        if (sessionRecord.id) {
          await prisma.session.update({
            where: { id: sessionRecord.id },
            data: { activeTenantId: null, activeEnvironmentId: null },
          });
        }
        return NextResponse.json({ environments: [] });
      }
    }

    const environments = await prisma.environment.findMany({
      where: { tenantId: sessionRecord.activeTenantId },
      orderBy: { type: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
        color: true,
        isDefault: true,
      },
    });

    return NextResponse.json({
      environments,
      activeEnvironmentId: sessionRecord.activeEnvironmentId,
    });
  } catch (error) {
    console.error('Error fetching environments:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
