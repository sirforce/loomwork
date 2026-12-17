import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';
import { prisma } from '@/lib/db';

export async function POST(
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
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    if (!currentUser?.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;

    const user = await prisma.user.update({
      where: { id },
      data: { isSuperAdmin: true },
      select: {
        id: true,
        email: true,
        name: true,
        isSuperAdmin: true,
      },
    });

    await recordAudit({
      action: 'people.super_admin.granted',
      category: 'ADMIN',
      resourceType: 'user',
      resourceId: id,
      resourceName: user.email,
      tenantId: null,
      metadata: { superAdmin: true },
    });

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Error granting super admin:', error);
    if (error instanceof Error && error.message.includes('Record not found')) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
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
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isSuperAdmin: true },
    });

    if (!currentUser?.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;

    // Cannot revoke your own super admin status
    if (id === session.user.id) {
      return NextResponse.json(
        { error: 'Cannot revoke your own super admin status' },
        { status: 400 }
      );
    }

    // Ensure there's at least one other super admin
    const superAdminCount = await prisma.user.count({
      where: { isSuperAdmin: true },
    });

    if (superAdminCount <= 1) {
      return NextResponse.json(
        { error: 'Cannot revoke the last super admin' },
        { status: 400 }
      );
    }

    const user = await prisma.user.update({
      where: { id },
      data: { isSuperAdmin: false },
      select: {
        id: true,
        email: true,
        name: true,
        isSuperAdmin: true,
      },
    });

    await recordAudit({
      action: 'people.super_admin.revoked',
      category: 'ADMIN',
      resourceType: 'user',
      resourceId: id,
      resourceName: user.email,
      tenantId: null,
      metadata: { superAdmin: true },
    });

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Error revoking super admin:', error);
    if (error instanceof Error && error.message.includes('Record not found')) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
