import type { CmsUnavailableError } from './cache';

/**
 * The page a visitor gets when the CMS can't be reached and there is no cached copy yet (a fresh server): a loud,
 * honest 503 rather than an empty page. The error itself (hosts, ports) goes to the log, never to the page.
 */
export function unavailablePage(err: CmsUnavailableError): Response {
  console.error(`[loomwork] ${err.message}`);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Content temporarily unavailable | Loomwork</title>
<style>
  body { font: 18px/1.6 system-ui, sans-serif; margin: 0; background: #14162b; color: #f4f4f8; display: grid; place-items: center; min-height: 100vh; }
  main { max-width: 36rem; padding: 2rem; }
  h1 { font-size: 1.8rem; line-height: 1.2; }
  a { color: #f2b654; }
  .bar { height: 6px; width: 64px; background: #f2b654; border-radius: 3px; }
</style>
</head>
<body>
<main>
  <div class="bar"></div>
  <h1>Content temporarily unavailable</h1>
  <p>This page is served from the Loomwork CMS, which this server can't reach right now, and it has no saved copy of the page yet. Please try again in a minute.</p>
  <p>The <a href="/docs/">developer guide</a> doesn't depend on the CMS and is still available, as is the <a href="https://github.com/sirforce/loomwork">source code</a>.</p>
</main>
</body>
</html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '60', 'cache-control': 'no-store' } });
}
