import type { APIRoute } from 'astro';

/** /sitemap.xml is the address people and some crawlers guess; the sitemap is at /sitemap-index.xml. */
export const prerender = false;
export const GET: APIRoute = ({ redirect }) => redirect('/sitemap-index.xml', 301);
