import type { APIRoute } from 'astro';
import { getIndex } from '@/lib/cms';
import { faviconTarget } from '@/lib/loomwork/site-pages';

/**
 * /favicon.ico: clients that ignore `<link rel="icon">` (feed readers, crawlers, link previews) ask for this address.
 * It redirects to the icon the pages name: the site's logo, else the starter's /favicon.svg. On demand, so the
 * redirect is a real one in a static build too.
 */
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const logo = await getIndex().then((index) => index.logo, () => null);
  return new Response(null, {
    status: 302,
    headers: { Location: new URL(faviconTarget(logo, '/favicon.svg'), url).toString(), 'Cache-Control': 'public, max-age=86400' },
  });
};
