/**
 * Browsers and crawlers ask for /favicon.ico whatever the page declares. The site's icon is /favicon.svg (see
 * nuxt.config.ts), so send them there. A real `public/favicon.ico` is served before this route.
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'public, max-age=86400');
  return sendRedirect(event, '/favicon.svg', 308);
});
