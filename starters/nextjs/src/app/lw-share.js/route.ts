import { SHARE_SCRIPT } from '@/lib/loomwork/social';

/** The share bar's browser script (spec 062): Copy link, the share sheet and `share` events. Static: built once. */
export const dynamic = 'force-static';
export function GET() {
  return new Response(SHARE_SCRIPT, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
}
