import { proxyText } from '@/lib/proxy-text';

/** Child sitemaps: /sitemaps/pages.xml, /sitemaps/posts.xml, /sitemaps/<collection>.xml */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!/^[a-z0-9_-]+\.xml$/i.test(file)) return new Response('Not found', { status: 404 });
  return proxyText(`/seo/sitemaps/${file}`, 'application/xml; charset=utf-8');
}
