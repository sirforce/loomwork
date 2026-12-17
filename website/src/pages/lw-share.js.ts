import { SHARE_SCRIPT } from '../lib/loomwork/social';

/** The share bar's browser script (spec 062): Copy link, the share sheet and `share` events. Built once. */
export const prerender = true;
export const GET = () =>
  new Response(SHARE_SCRIPT, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
