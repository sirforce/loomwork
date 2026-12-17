import { error } from '@sveltejs/kit';
import { textResponse } from '#lib/server/loomwork/text-output';

/** Child sitemaps: /sitemaps/pages.xml, /sitemaps/posts.xml, /sitemaps/<collection>.xml */
export const GET = ({ params }) => {
  if (!/^[a-z0-9_-]+\.xml$/i.test(params.name)) error(404);
  return textResponse({ sitemap: params.name }, 'application/xml; charset=utf-8');
};
