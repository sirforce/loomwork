import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import type { Prisma } from '@prisma/client';
import { recordAudit } from '@/lib/audit';

interface UserPreferences {
  colorMode?: 'light' | 'dark' | 'system';
}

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
      select: { preferences: true },
    });

    return NextResponse.json({
      preferences: (user?.preferences as UserPreferences) || {},
    });
  } catch (error) {
    console.error('Error fetching user preferences:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { colorMode } = body;

    // Validate colorMode if provided
    if (colorMode && !['light', 'dark', 'system'].includes(colorMode)) {
      return NextResponse.json(
        { error: 'Invalid color mode. Must be light, dark, or system.' },
        { status: 400 }
      );
    }

    // Get current preferences
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { preferences: true },
    });

    const currentPreferences =
      (currentUser?.preferences as UserPreferences) || {};

    // Merge new preferences
    const newPreferences: UserPreferences = {
      ...currentPreferences,
      ...(colorMode !== undefined && { colorMode }),
    };

    const user = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        preferences: newPreferences as unknown as Prisma.InputJsonValue,
      },
      select: { preferences: true },
    });

    await recordAudit({
      action: 'settings.theme.updated',
      category: 'ADMIN',
      resourceType: 'user',
      resourceId: session.user.id,
      tenantId: null,
      metadata: { colorMode },
    });

    return NextResponse.json({ preferences: user.preferences });
  } catch (error) {
    console.error('Error updating user preferences:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
