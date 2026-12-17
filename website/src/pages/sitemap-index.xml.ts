import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';
import { sitemapIndexXml } from '../lib/sitemap';

export const prerender = true;
export const GET: APIRoute = () => new Response(sitemapIndexXml(SITE.url, ['/sitemap-0.xml']), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
