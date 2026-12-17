import { proxyText } from '@/lib/proxy-text';

/** The sitemap index; its children are served from /sitemaps/<name>.xml. */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export function GET() {
  return proxyText('/seo/sitemap.xml', 'application/xml; charset=utf-8');
}
