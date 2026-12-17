/** The notification banners' browser script (spec 061), loaded from the page head when the site has banners. */
import { BANNER_SCRIPT } from '#lib/loomwork/banners';

// The same bytes for every site: written to the build once.
export const prerender = true;

export const GET = () =>
  new Response(BANNER_SCRIPT, {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
