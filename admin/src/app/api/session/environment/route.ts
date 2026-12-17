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

    const { environmentId } = await request.json();

    if (!environmentId) {
      return NextResponse.json({ error: 'Environment ID required' }, { status: 400 });
    }

    // Get current session's active tenant
    const sessionRecord = await prisma.session.findFirst({
      where: { userId: session.user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (!sessionRecord?.activeTenantId) {
      return NextResponse.json({ error: 'No active tenant' }, { status: 400 });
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

    // Update session with new environment
    await prisma.session.updateMany({
      where: { userId: session.user.id },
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

    // Get current session's active tenant
    const sessionRecord = await prisma.session.findFirst({
      where: { userId: session.user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (!sessionRecord?.activeTenantId) {
      return NextResponse.json({ environments: [] });
    }

    // Get all environments for active tenant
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
