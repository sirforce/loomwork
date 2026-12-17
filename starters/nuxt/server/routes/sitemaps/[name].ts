/** Child sitemaps: /sitemaps/pages.xml, /sitemaps/posts.xml, /sitemaps/<collection>.xml */
export default defineEventHandler((event) => {
  const name = getRouterParam(event, 'name') ?? '';
  if (!/^[a-z0-9_-]+\.xml$/i.test(name)) throw createError({ statusCode: 404 });
  return sendTextOutput(event, { sitemap: name }, 'application/xml; charset=utf-8');
});
