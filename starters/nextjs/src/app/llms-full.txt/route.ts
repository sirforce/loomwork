import { proxyText } from '@/lib/proxy-text';

/** llms-full.txt: every page and post as Markdown. */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export function GET() {
  return proxyText('/seo/llms-full.txt', 'text/plain; charset=utf-8');
}
