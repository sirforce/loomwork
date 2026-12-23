/**
 * /favicon.ico: clients that ignore `<link rel="icon">` (feed readers, crawlers, link previews) ask for this address.
 * It redirects to the icon every page names, src/app/icon.svg. Replace that file (or add a real favicon.ico in its
 * place and delete this route) to change the icon.
 */
export const dynamic = 'force-static';

export function GET() {
  return new Response(null, { status: 308, headers: { Location: '/icon.svg', 'Cache-Control': 'public, max-age=86400' } });
}
