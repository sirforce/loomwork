import { getPosts, getPublishedIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { buildRss } from '@/lib/loomwork/site';

/** RSS for the latest posts, built from the delivery API with the site's post URLs. */
// Rendered per request; the API response itself is cached (tag "loomwork"), so builds need no API access.
export const dynamic = 'force-dynamic';
export async function GET() {
  const index = await getPublishedIndex();
  const { data } = await getPosts({ page: 1, pageSize: 20 });
  return new Response(buildRss(index, data, config.siteUrl), {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=3600' },
  });
}
