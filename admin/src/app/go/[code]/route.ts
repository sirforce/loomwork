import { NextRequest, NextResponse } from 'next/server';
import { resolveShortLink } from '@/lib/short-links';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const targetUrl = await resolveShortLink(code);

    if (!targetUrl) {
      // Redirect to link-not-found page
      return NextResponse.redirect(new URL('/link-not-found', request.url));
    }

    // Redirect to the target URL
    return NextResponse.redirect(new URL(targetUrl, request.url));
  } catch (error) {
    console.error('Error resolving short link:', error);
    return NextResponse.redirect(new URL('/link-not-found', request.url));
  }
}
