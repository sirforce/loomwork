import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { createShortLink, listUserShortLinks } from '@/lib/short-links';
import { recordAudit } from '@/lib/audit';

export async function GET() {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const shortLinks = await listUserShortLinks(session.user.id);

    return NextResponse.json({ shortLinks });
  } catch (error) {
    console.error('Error fetching short links:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { targetUrl, expiresInDays } = body;

    if (!targetUrl) {
      return NextResponse.json(
        { error: 'targetUrl is required' },
        { status: 400 }
      );
    }

    // Validate targetUrl is a valid path (must start with /)
    if (!targetUrl.startsWith('/')) {
      return NextResponse.json(
        { error: 'targetUrl must be a valid path starting with /' },
        { status: 400 }
      );
    }

    const shortLink = await createShortLink(
      targetUrl,
      session.user.id,
      expiresInDays
    );

    await recordAudit({
      action: 'share.short_link.created',
      category: 'ADMIN',
      resourceType: 'short_link',
      resourceId: shortLink.id,
      metadata: { code: shortLink.code, expiresInDays: expiresInDays ?? null },
    });

    return NextResponse.json({ shortLink }, { status: 201 });
  } catch (error) {
    console.error('Error creating short link:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
