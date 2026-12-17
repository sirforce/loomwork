import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { audit, getAuditContext } from '@/lib/audit';
import type { Prisma } from '@prisma/client';
import {
  defaultBranding,
  mergeBranding,
  type TenantBranding,
} from '@/components/providers/branding-provider';

function isValidHexColor(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color);
}

export async function GET(
  _request: NextRequest,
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

    // Verify user has access (super admin or tenant member)
    if (!user?.isSuperAdmin) {
      const membership = await prisma.tenantMember.findFirst({
        where: {
          tenantId,
          userId: session.user.id,
        },
      });

      if (!membership) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { branding: true },
    });

    const branding = mergeBranding(tenant?.branding as TenantBranding | null);

    return NextResponse.json({ branding });
  } catch (error) {
    console.error('Error fetching branding:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
          { error: 'Only owners and admins can update branding' },
          { status: 403 }
        );
      }
    }

    const body = await request.json();

    // Validate colors if provided
    if (body.colors) {
      const colorFields = [
        'primary',
        'primaryForeground',
        'accent',
        'accentForeground',
      ];
      for (const field of colorFields) {
        if (body.colors[field] && !isValidHexColor(body.colors[field])) {
          return NextResponse.json(
            { error: `Invalid color for ${field}. Must be a hex color (e.g., #3b82f6)` },
            { status: 400 }
          );
        }
      }
    }

    // Get current branding
    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { branding: true },
    });

    const currentBranding = mergeBranding(
      currentTenant?.branding as TenantBranding | null
    );

    // Merge new branding
    const newBranding: TenantBranding = {
      ...currentBranding,
      ...(body.logo !== undefined && { logo: body.logo }),
      ...(body.favicon !== undefined && { favicon: body.favicon }),
      colors: {
        ...currentBranding.colors,
        ...(body.colors || {}),
      },
    };

    const tenant = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        branding: newBranding as unknown as Prisma.InputJsonValue,
      },
      select: { branding: true },
    });

    // Audit log
    const context = await getAuditContext();
    audit(
      {
        action: 'admin.branding.updated',
        category: 'ADMIN',
        resourceType: 'tenant',
        resourceId: tenantId,
        metadata: {
          changedFields: Object.keys(body),
        },
      },
      { ...context, tenantId }
    );

    return NextResponse.json({
      branding: mergeBranding(tenant.branding as unknown as TenantBranding),
    });
  } catch (error) {
    console.error('Error updating branding:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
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
          { error: 'Only owners and admins can reset branding' },
          { status: 403 }
        );
      }
    }

    // Reset to default branding
    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        branding: defaultBranding as unknown as Prisma.InputJsonValue,
      },
    });

    // Audit log
    const context = await getAuditContext();
    audit(
      {
        action: 'admin.branding.reset',
        category: 'ADMIN',
        resourceType: 'tenant',
        resourceId: tenantId,
      },
      { ...context, tenantId }
    );

    return NextResponse.json({ branding: defaultBranding });
  } catch (error) {
    console.error('Error resetting branding:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
