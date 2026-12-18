import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { recordAudit } from '@/lib/audit';

// GET - Get current user profile
export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        emailVerified: true,
        isSuperAdmin: true,
        createdAt: true,
        preferences: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Error fetching user profile:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// PATCH - Update user profile
export async function PATCH(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Spec 058: the read-only demo account keeps its profile
    const flags = await prisma.user.findUnique({ where: { id: session.user.id }, select: { isDemoVisitor: true } });
    if (flags?.isDemoVisitor) {
      await recordAudit({
        action: 'people.profile.updated',
        category: 'ADMIN',
        outcome: 'DENIED',
        resourceType: 'user',
        resourceId: session.user.id,
        tenantId: null,
        metadata: { reason: 'demo_visitor' },
      });
      return NextResponse.json({ error: 'The demo account is read-only: its profile can not be changed.' }, { status: 403 });
    }

    const body = await request.json();
    const { name, image } = body;

    // Validate name if provided
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 100) {
        return NextResponse.json(
          { error: 'Name must be a non-empty string of at most 100 characters' },
          { status: 400 }
        );
      }
    }

    // Validate image URL if provided (http(s) only)
    if (image !== undefined && image !== null) {
      if (typeof image !== 'string' || image.length > 2048) {
        return NextResponse.json(
          { error: 'Image must be a string URL or null' },
          { status: 400 }
        );
      }
      try {
        const url = new URL(image);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          return NextResponse.json({ error: 'Image URL must use http or https' }, { status: 400 });
        }
      } catch {
        return NextResponse.json(
          { error: 'Image must be a valid URL' },
          { status: 400 }
        );
      }
    }

    const updateData: { name?: string; image?: string | null } = {};
    if (name !== undefined) updateData.name = name.trim();
    if (image !== undefined) updateData.image = image;

    const user = await prisma.user.update({
      where: { id: session.user.id },
      data: updateData,
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        emailVerified: true,
        isSuperAdmin: true,
        createdAt: true,
        preferences: true,
      },
    });

    await recordAudit({
      action: 'people.profile.updated',
      category: 'ADMIN',
      resourceType: 'user',
      resourceId: session.user.id,
      tenantId: null,
      metadata: { changedFields: Object.keys(updateData) },
    });

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Error updating user profile:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
