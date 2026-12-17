/**
 * Smoke test against a running site backed by a live Loomwork API (e.g. `pnpm demo`).
 *
 *   SMOKE_BASE_URL=http://localhost:4100 LOOMWORK_PREVIEW_TOKEN=… SMOKE_SCAN_DIR=.next node --test tests/smoke/
 *
 * Fetches the key routes and checks status, <title>, canonical, og:image and JSON-LD,
 * and that the preview (write) token appears nowhere in the HTML or the built assets.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = (process.env.SMOKE_BASE_URL ?? 'http://localhost:4100').replace(/\/+$/, '');
const WRITE_TOKEN = process.env.LOOMWORK_PREVIEW_TOKEN ?? '';
const SCAN_DIR = process.env.SMOKE_SCAN_DIR ?? '';
const WEBHOOK_SECRET = process.env.LOOMWORK_WEBHOOK_SECRET ?? '';

const pages = new Map();
async function get(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual', ...opts });
  const text = await res.text();
  if (res.headers.get('content-type')?.includes('text/html')) pages.set(path, text);
  return { res, text };
}
const pathOf = (url) => new URL(url).pathname.replace(/\/+$/, '') || '/';
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

/** Pick routes from the site's own sitemap and feed, so the test works for any content set. */
async function discover() {
  const index = (await get('/sitemap.xml')).text;
  const children = locs(index).map(pathOf);
  const pagePaths = locs((await get('/sitemaps/pages.xml')).text).map(pathOf);
  const collectionSitemap = children.find((c) => !/\/(pages|posts)\.xml$/.test(c));
  const collectionPaths = collectionSitemap ? locs((await get(collectionSitemap)).text).map(pathOf) : [];
  const rss = (await get('/rss.xml')).text;
  const postPath = pathOf(/<item>[\s\S]*?<link>([^<]+)<\/link>/.exec(rss)[1]);
  const blogPath = postPath.split('/').slice(0, -1).join('/');
  const landing = pagePaths.find((p) => /^\/[^/]+$/.test(p) && !['/faq', '/contact'].includes(p));
  return { postPath, blogPath, landing, collectionPath: collectionPaths[0] };
}

const routes = await discover();
const htmlRoutes = [
  ['home', '/'],
  ['landing page', routes.landing],
  ['blog index', routes.blogPath],
  ['post', routes.postPath],
  ['FAQ', '/faq'],
  ['contact', '/contact'],
  ['collection item', routes.collectionPath],
];
const site = await (await fetch(`${BASE}/robots.txt`)).text();
void site;

for (const [name, path] of htmlRoutes) {
  test(`${name} (${path}) renders with complete SEO`, { skip: !path && 'not in this content set' }, async () => {
    const { res, text } = await get(path);
    assert.equal(res.status, 200, `${path} → ${res.status}`);
    assert.match(text, /<title>[^<]+<\/title>/, 'has a <title>');
    assert.equal((text.match(/<title>/g) ?? []).length, 1, 'exactly one <title>');
    assert.match(text, /<link rel="canonical" href="https?:\/\/[^"]+"/, 'has a canonical link');
    assert.match(text, /<meta property="og:image" content="https?:\/\/[^"]+"/, 'has og:image');
    const ld = [...text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(ld.length > 0, 'has JSON-LD');
    for (const json of ld) {
      const node = JSON.parse(json);
      assert.ok(node['@type'], 'JSON-LD node has @type');
    }
    assert.match(text, /<html[^>]* lang="[a-z-]+"/i, 'declares the page language');
  });
}

test('localized home (/fr) renders when the content has French', async (t) => {
  const { res, text } = await get('/fr');
  if (res.status === 404) return t.skip('no fr locale in this content set');
  assert.equal(res.status, 200);
  assert.match(text, /<html[^>]* lang="fr"/);
  assert.match(text, /<title>[^<]+<\/title>/);
  assert.match(text, /<link rel="canonical"/);
  assert.match(text, /application\/ld\+json/);
});

test('robots.txt, sitemap.xml and llms.txt are served from the API', async () => {
  const robots = await get('/robots.txt');
  assert.equal(robots.res.status, 200);
  assert.match(robots.text, /User-agent:/i);
  assert.match(robots.text, /Sitemap:/i);
  const sitemap = await get('/sitemap.xml');
  assert.equal(sitemap.res.status, 200);
  assert.match(sitemap.text, /<sitemapindex/);
  const child = await get('/sitemaps/pages.xml');
  assert.equal(child.res.status, 200);
  assert.match(child.text, /<urlset/);
  const llms = await get('/llms.txt');
  assert.equal(llms.res.status, 200);
  assert.match(llms.text, /^# /);
  const full = await get('/llms-full.txt');
  assert.equal(full.res.status, 200);
  const rss = await get('/rss.xml');
  assert.equal(rss.res.status, 200);
  assert.match(rss.text, /<rss version="2.0"/);
});

test('unknown paths return 404', async () => {
  const { res } = await get('/this-page-does-not-exist-123');
  assert.equal(res.status, 404);
});

test('preview requires the secret', async (t) => {
  const { res } = await get('/api/preview?secret=wrong&path=/');
  if (res.status === 404) return t.skip('static build: preview needs the server adapter');
  assert.equal(res.status, 401);
});

test('revalidation webhook verifies the signature', async (t) => {
  const body = JSON.stringify({ event: 'post.published', timestamp: new Date().toISOString(), data: { slug: 'smoke-test' } });
  const bad = await fetch(`${BASE}/api/revalidate`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-cms-timestamp': '1', 'x-cms-signature': 'sha256=00' } });
  if (bad.status === 404) return t.skip('static build: rebuild on webhook instead');
  assert.equal(bad.status, 401);
  if (!WEBHOOK_SECRET) return;
  const ts = Math.floor(Date.now() / 1000);
  const sig = `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(`${ts}.${body}`).digest('hex')}`;
  const ok = await fetch(`${BASE}/api/revalidate`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-cms-timestamp': String(ts), 'x-cms-signature': sig } });
  assert.equal(ok.status, 200);
});

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) {
      if (name === 'cache' || name === 'node_modules') continue;
      yield* files(p);
    } else if (/\.(html|js|mjs|css|json|txt|xml|rsc|body|map)$/.test(name)) yield p;
  }
}

test('the write (preview) token is never in HTML or built assets', { skip: !WRITE_TOKEN && 'LOOMWORK_PREVIEW_TOKEN not set' }, async () => {
  for (const [path, html] of pages) assert.ok(!html.includes(WRITE_TOKEN), `write token found in ${path}`);
  // client-side bundles linked from the pages
  const scripts = new Set();
  for (const html of pages.values()) for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) scripts.add(m[1]);
  for (const src of scripts) {
    const js = await (await fetch(new URL(src, BASE))).text();
    assert.ok(!js.includes(WRITE_TOKEN), `write token found in ${src}`);
  }
  if (SCAN_DIR && existsSync(SCAN_DIR)) {
    for (const file of files(SCAN_DIR)) {
      if (/\/server\//.test(file) && !/\/(app|pages)\/.*\.(html|rsc|body)$/.test(file)) continue; // server code may read env at runtime
      assert.ok(!readFileSync(file, 'utf8').includes(WRITE_TOKEN), `write token found in ${file}`);
    }
  }
});

// --- launch: contact form, privacy, demo notices, site config (spec 052/053) -----------------

test('contact page renders the CMS form with the honeypot and no keys', async () => {
  const { res, text } = await get('/contact');
  assert.equal(res.status, 200);
  assert.match(text, /data-lw-form="contact"/, 'renders the form');
  assert.match(text, /name="website"/, 'has the honeypot');
  assert.match(text, /aria-describedby="[^"]*-error"/, 'errors are linked to fields');
  assert.doesNotMatch(text, /cms_(read|write)_[0-9a-f]{32}/, 'no API key in the page');
});

test('privacy page says what is collected, retention and the contact address', async () => {
  const { res, text } = await get('/privacy');
  assert.equal(res.status, 200);
  assert.match(text, /What we collect/);
  assert.match(text, /12 months/);
  assert.match(text, /info@loomwork\.link/);
});

test('every page links to Loomwork, the AGPL source, the author, contact and privacy', async () => {
  const { text } = await get('/');
  for (const href of ['https://www.loomwork.link', 'https://github.com/sirforce/loomwork', 'https://brentferree.com/loomwork', '/contact', '/privacy']) {
    assert.ok(text.includes(`href="${href}"`), `links to ${href}`);
  }
});

test('demo sites show the demo bar, the sample pill, more demos and "(Loomwork demo)" titles', async (t) => {
  const { text } = await get('/');
  if (!text.includes('class="demo-banner"')) return t.skip('LOOMWORK_DEMO is off');
  assert.match(text, /role="note"/);
  assert.match(text, /is a fictional business\. Nothing here is real or for sale\./);
  assert.match(text, /class="sample-badge"/);
  assert.match(text, /href="https:\/\/www\.loomwork\.link\/demos\/"/);
  assert.match(text, /<title>[^<]*\(Loomwork demo\)<\/title>/);
  assert.equal((await get('/demo')).res.status, 200);
});

test('site config is public and holds no secrets', async () => {
  const res = await fetch(`${BASE}/api/site-config`);
  assert.equal(res.status, 200);
  const text = await res.text();
  const body = JSON.parse(text);
  assert.ok('analytics' in body && 'turnstileSiteKey' in body);
  assert.doesNotMatch(text, /cms_(read|write)_|secret/i);
});

test('form routes reject bad keys and bodies without calling the API', async () => {
  const bad = await fetch(`${BASE}/api/forms/NOT_A_KEY`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"answers":{}}' });
  assert.equal(bad.status, 404);
  const noAnswers = await fetch(`${BASE}/api/forms/contact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[]' });
  assert.equal(noAnswers.status, 400);
  const def = await fetch(`${BASE}/api/forms/contact`);
  assert.equal(def.status, 200);
  const { form } = await def.json();
  assert.ok(Array.isArray(form.definition.fields), 'returns a definition (CMS form or the built-in one)');
});
