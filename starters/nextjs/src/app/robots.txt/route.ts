import { proxyText } from '@/lib/proxy-text';

/** robots.txt from the API (environment noindex, AI crawler rules, sitemap URL). */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export function GET() {
  return proxyText('/seo/robots.txt', 'text/plain; charset=utf-8');
}
