import { proxyText } from '@/lib/proxy-text';

/** llms.txt: the site summary and links to key pages, for AI agents. */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export function GET() {
  return proxyText('/seo/llms.txt', 'text/plain; charset=utf-8');
}
