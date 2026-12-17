import type { APIRoute } from 'astro';
import { getSiteSettings } from '../lib/cms';
import { loadSiteTheme, siteManifest } from '../lib/site-theme';

/** The web app manifest: the site theme's colours (spec 060), the brand theme when the CMS has none. */
export const GET: APIRoute = async () =>
  new Response(JSON.stringify(siteManifest(await loadSiteTheme(getSiteSettings))), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
  });
