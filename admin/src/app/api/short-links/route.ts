import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { createShortLink, listUserShortLinks } from '@/lib/short-links';
import { recordAudit } from '@/lib/audit';
import { safeShortLinkTarget, validExpiresInDays } from '@/lib/short-links/target';
import { isDemoVisitor, READ_ONLY_MESSAGE } from '@/lib/demo-visitor';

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

    // Spec 058: the shared demo account stores nothing
    if (await isDemoVisitor(session.user.id)) {
      return NextResponse.json({ error: READ_ONLY_MESSAGE }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as { targetUrl?: unknown; expiresInDays?: unknown } | null;
    const expiresInDays = body?.expiresInDays;

    // Only a path on this site: `//host`, `/\host`, schemes and control characters are refused (and again in /go)
    const targetUrl = safeShortLinkTarget(body?.targetUrl, request.nextUrl.origin);
    if (!targetUrl) {
      return NextResponse.json(
        { error: 'targetUrl must be a path on this site, starting with a single /' },
        { status: 400 }
      );
    }
    if (!validExpiresInDays(expiresInDays)) {
      return NextResponse.json(
        { error: 'expiresInDays must be a whole number of days from 1 to 365' },
        { status: 400 }
      );
    }

    const shortLink = await createShortLink(
      targetUrl,
      session.user.id,
      (expiresInDays as number | null | undefined) ?? undefined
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
