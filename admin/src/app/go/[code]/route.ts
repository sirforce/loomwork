import { NextRequest, NextResponse } from 'next/server';
import { resolveShortLink } from '@/lib/short-links';
import { safeShortLinkTarget } from '@/lib/short-links/target';

// A relative Location: the browser stays on the host it asked, whatever the server thinks its own URL is
const redirect = (location: string) => new NextResponse(null, { status: 307, headers: { Location: location } });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const stored = await resolveShortLink(code);

    // Checked again here: a link stored before targets were validated must not send anyone off-site
    const target = stored ? safeShortLinkTarget(stored, request.nextUrl.origin) : null;
    if (!target) {
      return redirect('/link-not-found');
    }

    return redirect(target);
  } catch (error) {
    console.error('Error resolving short link:', error);
    return redirect('/link-not-found');
  }
}
