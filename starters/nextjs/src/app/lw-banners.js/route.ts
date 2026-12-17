import { BANNER_SCRIPT } from '@/lib/loomwork/banners';

/** The notification banners' browser script (spec 061), loaded from the page head. Static: built once. */
export const dynamic = 'force-static';
export function GET() {
  return new Response(BANNER_SCRIPT, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
}
