import { BANNER_SCRIPT } from '../lib/loomwork/banners';

/** The notification banners' browser script (spec 061), loaded from the page head. Built once. */
export const prerender = true;
export const GET = () =>
  new Response(BANNER_SCRIPT, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
