/**
 * Browsers and crawlers ask for /favicon.ico whatever the page declares. The site's icon is /favicon.svg (see
 * app.html), so send them there. A real `static/favicon.ico` is served before this route.
 */
export const GET = () =>
  new Response(null, { status: 308, headers: { location: '/favicon.svg', 'cache-control': 'public, max-age=86400' } });
