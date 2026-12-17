import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { loadPosts } from '../lib/cms/site';
import { SITE } from '../lib/site';

/** The blog's RSS feed, from the CMS posts. */
export async function GET(context: APIContext) {
  const posts = await loadPosts();
  return rss({
    title: 'Loomwork blog',
    description: 'Release notes, guides and technical write-ups from the Loomwork project.',
    site: context.site ?? SITE.url,
    items: posts.map((p) => ({ title: p.title, description: p.description, pubDate: p.published, link: p.path, categories: p.tags })),
    customData: '<language>en</language>',
  });
}
