import type { APIRoute, GetStaticPaths } from 'astro';
import { getText } from '@/lib/cms';
import { textResponse } from '@/lib/text-endpoint';

/** Child sitemaps (pages, posts and collections), as listed in the sitemap index. */
export const getStaticPaths = (async () => {
  const { body } = await getText('/seo/sitemap.xml');
  const files = [...body.matchAll(/\/sitemaps\/([a-z0-9_-]+\.xml)/gi)].map((m) => m[1]!);
  return [...new Set(files)].map((file) => ({ params: { file } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) => {
  const file = String(params.file ?? '');
  if (!/^[a-z0-9_-]+\.xml$/i.test(file)) return new Response('Not found', { status: 404 });
  return textResponse(`/seo/sitemaps/${file}`);
};
