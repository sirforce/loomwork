/** The share bar's browser script (spec 062), loaded (deferred) on pages with a share bar. */
import { SHARE_SCRIPT } from '#lib/loomwork/social';

// The same bytes for every site: written to the build once.
export const prerender = true;

export const GET = () =>
  new Response(SHARE_SCRIPT, {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
