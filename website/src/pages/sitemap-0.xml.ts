import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';
import { urlsetXml } from '../lib/sitemap';
import { sitePaths } from '../lib/site-paths';

/** Every indexable page, with posts and quick starts from the CMS (rendered on request). */
export const GET: APIRoute = async () =>
  new Response(urlsetXml(SITE.url, await sitePaths()), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
