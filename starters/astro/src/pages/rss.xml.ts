import type { APIRoute } from 'astro';
import { dataSource, getIndex } from '@/lib/cms';
import { buildRss } from '@/lib/loomwork/site';

/** RSS for the latest posts, with the site's post URLs. */
export const GET: APIRoute = async ({ site }) => {
  const index = await getIndex();
  const { data } = await dataSource().posts({ page: 1, pageSize: 20 });
  return new Response(buildRss(index, data, site?.toString()), { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
};
