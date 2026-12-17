import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { headers } from 'next/headers';
import { audit, getAuditContext } from '@/lib/audit';
import type { Prisma } from '@prisma/client';
import {
  mergeBranding,
  type TenantBranding,
} from '@/components/providers/branding-provider';

const ALLOWED_TYPES = ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'];
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB

export async function POST(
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

    // Verify user is owner or admin
    const membership = await prisma.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
        role: { in: ['OWNER', 'ADMIN'] },
      },
    });

    if (!membership) {
      return NextResponse.json(
        { error: 'Only owners and admins can update logo' },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    // Validate file type
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: 'Invalid file type. Use PNG, SVG, JPEG, or WebP.' },
        { status: 400 }
      );
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'File too large. Maximum size is 2MB.' },
        { status: 400 }
      );
    }

    // Convert to base64 data URL
    // In production, replace this with proper cloud storage (Cloudinary, S3, etc.)
    const buffer = await file.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const dataUrl = `data:${file.type};base64,${base64}`;

    // Get current branding
    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { branding: true },
    });

    const currentBranding = mergeBranding(
      currentTenant?.branding as TenantBranding | null
    );

    // Update branding with new logo
    const logo = {
      url: dataUrl,
      // Note: Getting actual dimensions would require image processing library
      // For now, we'll rely on CSS to handle sizing
    };

    const newBranding: TenantBranding = {
      ...currentBranding,
      logo,
    };

    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        branding: newBranding as unknown as Prisma.InputJsonValue,
      },
    });

    // Audit log
    const context = await getAuditContext();
    audit(
      {
        action: 'admin.branding.logo_uploaded',
        category: 'ADMIN',
        resourceType: 'tenant',
        resourceId: tenantId,
        metadata: {
          fileType: file.type,
          fileSize: file.size,
        },
      },
      { ...context, tenantId }
    );

    return NextResponse.json({ logo });
  } catch (error) {
    console.error('Error uploading logo:', error);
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

    // Verify user is owner or admin
    const membership = await prisma.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
        role: { in: ['OWNER', 'ADMIN'] },
      },
    });

    if (!membership) {
      return NextResponse.json(
        { error: 'Only owners and admins can remove logo' },
        { status: 403 }
      );
    }

    // Get current branding and remove logo
    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { branding: true },
    });

    const currentBranding = mergeBranding(
      currentTenant?.branding as TenantBranding | null
    );

    const newBranding: TenantBranding = {
      ...currentBranding,
      logo: undefined,
    };

    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        branding: newBranding as unknown as Prisma.InputJsonValue,
      },
    });

    // Audit log
    const context = await getAuditContext();
    audit(
      {
        action: 'admin.branding.logo_removed',
        category: 'ADMIN',
        resourceType: 'tenant',
        resourceId: tenantId,
      },
      { ...context, tenantId }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error removing logo:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
