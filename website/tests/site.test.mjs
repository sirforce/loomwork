/**
 * Checks on the built site (run `pnpm build` first). node:test only.
 *
 * The site renders its marketing pages from Loomwork, so this starts the built server (dist/server/entry.mjs)
 * against a fixture CMS serving the `loomwork-site` sample set (tests/fixtures/cms-server.mjs), crawls every page
 * it links to, and checks each one: title, description, canonical, share image, JSON-LD, one <h1>, links and
 * fragments, sitemap, robots.txt, llms files, RSS, and that no other CMS product is named. Then it checks the
 * behaviour around the CMS: caching and the revalidation webhook, the last good copy when the CMS is down, the
 * loud 503 page on a fresh server, the form proxy, the sample downloads and analytics config.
 *
 * Ports: 4403 (fixture CMS), 4404 (site), 4405 (a site with no reachable CMS); SITE_TEST_PORT_BASE=<n> moves them to
 * n+3, n+4, n+5 (and n+9 for the unreachable CMS) to run beside another copy.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startFixtureCms } from './fixtures/cms-server.mjs';

const SITE = 'https://www.loomwork.link';
const ENTRY = fileURLToPath(new URL('../dist/server/entry.mjs', import.meta.url));
const CWD = fileURLToPath(new URL('..', import.meta.url));
const WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
const VISITOR_PASSWORD = 'visitor-pass-from-env';

assert.ok(existsSync(ENTRY), 'dist/server/entry.mjs not found: run `pnpm build` first');

// --- servers ----------------------------------------------------------------------------------

const children = [];
async function startSite(port, env) {
  const child = spawn(process.execPath, [ENTRY], {
    cwd: CWD,
    env: { PATH: process.env.PATH, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'production', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`site exited: ${log}`);
    try {
      await fetch(`${base}/robots.txt`);
      return { base, log: () => log };
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`site did not start: ${log}`);
}

const PORT_BASE = Number(process.env.SITE_TEST_PORT_BASE ?? 4400);
const cms = await startFixtureCms({ port: PORT_BASE + 3 });
const site = await startSite(PORT_BASE + 4, {
  LOOMWORK_API_URL: cms.url,
  LOOMWORK_READ_TOKEN: cms.token,
  LOOMWORK_WEBHOOK_SECRET: WEBHOOK_SECRET,
  SHOWCASE_VISITOR_PASSWORD_PUBLIC: VISITOR_PASSWORD,
  POSTHOG_KEY: 'phc_testprojectkey0123456789',
  LOOMWORK_SITE_ID: 'www',
});
after(async () => {
  for (const c of children) c.kill();
  await cms.close();
});

// --- crawl ------------------------------------------------------------------------------------

const MISSING = '/this-page-does-not-exist/';
const responses = new Map(); // path -> { status, type, text?, buf?, location? }
const TEXT = /^(text\/|application\/(json|xml|rss\+xml)|image\/svg)/;

async function get(path, method = 'GET') {
  const res = await fetch(`${site.base}${path}`, { method, redirect: 'manual' });
  const type = res.headers.get('content-type') ?? '';
  const entry = { status: res.status, type, location: res.headers.get('location') };
  if (method === 'GET') {
    if (TEXT.test(type)) entry.text = await res.text();
    else entry.buf = Buffer.from(await res.arrayBuffer());
  }
  return entry;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** Internal links of a page: [raw, path, hash] (including the dark variant a lightbox link switches to). */
function links(html) {
  const out = [];
  for (const m of html.matchAll(/\s(?:href|src|srcset|data-lightbox-(?:light|dark))="([^"]+)"/g)) {
    let raw = decode(m[1]).split(/\s+/)[0];
    if (raw.startsWith(SITE)) raw = raw.slice(SITE.length) || '/';
    if (raw.startsWith('#') || !raw.startsWith('/') || raw.startsWith('//')) continue;
    const url = new URL(raw, SITE);
    out.push([raw, url.pathname, url.hash]);
  }
  return out;
}

const queue = ['/', '/sitemap-index.xml', '/sitemap-0.xml', '/robots.txt', '/llms.txt', '/llms-full.txt', '/rss.xml', '/samples/index.json', MISSING];
const seen = new Set(queue);
while (queue.length) {
  const batch = queue.splice(0, 8);
  await Promise.all(
    batch.map(async (path) => {
      const heavy = /^\/samples\/.+\.loomwork\.json$/.test(path) || /^\/(_astro|pagefind)\//.test(path);
      const r = await get(path, heavy ? 'HEAD' : 'GET');
      responses.set(path, r);
      const found = [];
      if (r.text && r.type.includes('text/html')) {
        found.push(...links(r.text).map(([, p]) => p));
        for (const m of r.text.matchAll(/<meta property="og:image" content="([^"]+)"/g)) found.push(new URL(m[1]).pathname);
      }
      if (r.text && r.type.includes('xml')) for (const m of r.text.matchAll(/<loc>([^<]+)<\/loc>/g)) found.push(new URL(m[1]).pathname);
      for (const p of found) {
        if (seen.has(p)) continue;
        seen.add(p);
        queue.push(p);
      }
    })
  );
}

const pages = [...responses]
  .filter(([path, r]) => r.type.includes('text/html') && (r.status === 200 || path === MISSING))
  .map(([path, r]) => ({ path, html: r.text, notFound: path === MISSING }));

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const metaContent = (html, key, value) => {
  for (const m of html.matchAll(/<meta\s[^>]*>/g)) if (attr(m[0], key) === value) return attr(m[0], 'content');
  return undefined;
};

test('the crawl found the site', () => {
  assert.ok(pages.length >= 40, `only ${pages.length} pages`);
  for (const p of ['/', '/features/', '/tour/', '/demos/', '/starters/', '/pricing/', '/community/', '/roadmap/', '/samples/', '/blog/', '/contact/', '/privacy/', '/changelog/', '/docs/', '/docs/quick-start/']) {
    assert.equal(responses.get(p)?.status, 200, `${p} → ${responses.get(p)?.status}`);
  }
  for (const fw of ['nextjs', 'astro', 'nuxt', 'sveltekit', 'aspnetcore']) assert.equal(responses.get(`/start/${fw}/`)?.status, 200, `/start/${fw}/`);
  assert.equal(responses.get(MISSING).status, 404);
});

test('the docs: feature pages render, and the sidebar groups them', () => {
  const groups = ['Get started', 'Content', 'Forms and commerce', 'Site settings', 'Delivery', 'Operating', 'Build'];
  const pagesByGroup = {
    'Forms and commerce': ['/docs/forms/', '/docs/products/', '/docs/commerce/', '/docs/orders/'],
    'Site settings': ['/docs/themes/', '/docs/analytics/'],
    Operating: ['/docs/team-roles/', '/docs/audit-log/'],
    Build: ['/docs/cli/'],
  };
  for (const paths of Object.values(pagesByGroup)) for (const p of paths) assert.equal(responses.get(p)?.status, 200, `${p} → ${responses.get(p)?.status}`);
  const page = responses.get('/docs/forms/').text;
  const navStart = page.indexOf('aria-label="Guide"');
  const html = page.slice(navStart, page.indexOf('</nav>', navStart));
  const labels = [...html.matchAll(/<p class="group-label"[^>]*>([^<]+)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(labels, groups, 'sidebar groups in order');
  for (const [group, paths] of Object.entries(pagesByGroup)) {
    const start = html.search(new RegExp(`<p class="group-label"[^>]*>${group}</p>`));
    const end = html.indexOf('<p class="group-label"', start + 1);
    const block = html.slice(start, end === -1 ? undefined : end);
    for (const p of paths) assert.ok(block.includes(`href="${p}"`), `${p} is under ${group}`);
  }
  assert.match(html, /<a href="\/docs\/forms\/"[^>]*aria-current="page"/, 'the current page is marked');
  assert.match(responses.get('/docs/').text, /href="\/docs\/orders\/"/, 'the docs index links the new pages');
});

for (const page of pages) {
  test(`head and structure: ${page.path}`, () => {
    const { html } = page;
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim();
    assert.ok(title && title.length >= 10 && title.length <= 70, `title missing or odd length: "${title}"`);
    assert.equal((html.match(/<title>/g) ?? []).length, 1, 'exactly one <title>');
    const description = metaContent(html, 'name', 'description');
    assert.ok(description && description.length >= 50 && description.length <= 170, `meta description length ${description?.length}`);
    // /changelog/ embeds CHANGELOG.md (its own h1) inside <details>; count only the page chrome.
    const h1Html = page.path === '/changelog/' ? html.replace(/<details[\s\S]*?<\/details>/i, '') : html;
    assert.equal((h1Html.match(/<h1[\s>]/g) ?? []).length, 1, 'exactly one <h1>');
    assert.match(html, /<html lang="en"/);

    const ogImage = metaContent(html, 'property', 'og:image');
    assert.ok(ogImage?.startsWith(`${SITE}/`), `og:image must be absolute on ${SITE}: ${ogImage}`);
    const img = responses.get(new URL(ogImage).pathname);
    assert.equal(img?.status, 200, `og:image not served: ${ogImage}`);
    assert.equal(img.buf.readUInt32BE(16), 1200, 'og:image width');
    assert.equal(img.buf.readUInt32BE(20), 630, 'og:image height');
    for (const key of ['og:title', 'og:description', 'og:url', 'og:type']) assert.ok(metaContent(html, 'property', key), `${key} missing`);
    assert.equal(metaContent(html, 'name', 'twitter:card'), 'summary_large_image');

    const canonicals = [...html.matchAll(/<link\s[^>]*rel="canonical"[^>]*>/g)].map((m) => attr(m[0], 'href'));
    if (!page.notFound) {
      assert.equal(canonicals.length, 1, 'exactly one canonical');
      assert.equal(canonicals[0], `${SITE}${page.path}`, 'canonical matches the page URL');
      assert.equal(metaContent(html, 'property', 'og:url'), canonicals[0]);
      assert.match(metaContent(html, 'name', 'robots') ?? '', /^index/);
    } else {
      assert.equal(canonicals.length, 0, 'no canonical on the 404 page');
      assert.match(metaContent(html, 'name', 'robots') ?? '', /noindex/);
    }
  });

  test(`JSON-LD is valid: ${page.path}`, () => {
    const blocks = [...page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(blocks.length >= 2, 'at least WebSite and Organization');
    const types = [];
    for (const raw of blocks) {
      const node = JSON.parse(raw);
      assert.equal(node['@context'], 'https://schema.org');
      assert.ok(typeof node['@type'] === 'string' && node['@type'].length > 0, '@type');
      types.push(node['@type']);
      if (node['@type'] === 'BreadcrumbList') {
        node.itemListElement.forEach((item, i) => {
          assert.equal(item.position, i + 1);
          assert.ok(item.item.startsWith(SITE));
        });
      }
      if (node['@type'] === 'SoftwareApplication') assert.equal(node.offers.price, '0');
      if (node['@type'] === 'BlogPosting' || node['@type'] === 'TechArticle') assert.ok(node.headline && node.image && node.publisher, `${node['@type']} needs headline, image and publisher`);
      if (node['@type'] === 'BlogPosting') assert.ok(node.datePublished && node.author);
      if (node['@type'] === 'HowTo') assert.ok(node.step.length >= 3, 'HowTo steps');
    }
    assert.ok(types.includes('WebSite') && types.includes('Organization'));
    if (page.path !== '/' && !page.notFound) assert.ok(types.includes('BreadcrumbList'), 'breadcrumbs');
    if (page.path.startsWith('/docs/')) assert.ok(types.includes('TechArticle'), 'docs are TechArticles');
    if (/^\/blog\/[^/]+\/$/.test(page.path)) assert.ok(types.includes('BlogPosting'), 'posts are BlogPostings');
    if (/^\/start\/[^/]+\/$/.test(page.path)) assert.ok(types.includes('HowTo'), 'quick starts are HowTos');
    if (page.path === '/') assert.ok(types.includes('SoftwareApplication'));
  });
}

// Spec 062: every kind of page shared from www unfurls with its own title, description and image
const metaAll = (html, key) => [...html.matchAll(/<meta\s[^>]*>/g)].filter((m) => attr(m[0], 'property') === key || attr(m[0], 'name') === key).map((m) => attr(m[0], 'content'));
const OG_SET = ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'og:locale', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt'];
function assertOwnCard(path, extra = []) {
  const page = pages.find((p) => p.path === path);
  assert.ok(page, `${path} was not crawled`);
  const { html } = page;
  for (const key of [...OG_SET, ...extra]) assert.equal(metaAll(html, key).filter(Boolean).length, key === 'article:tag' ? metaAll(html, key).length : 1, `${path}: exactly one ${key}`);
  assert.equal(metaContent(html, 'property', 'og:url'), `${SITE}${path}`, `${path}: og:url is the canonical URL`);
  assert.equal(metaContent(html, 'property', 'og:description'), metaContent(html, 'name', 'description'), `${path}: og:description is the page's own`);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1].replace(/<[^>]+>/g, '').trim();
  return { html, h1, image: metaContent(html, 'property', 'og:image') };
}

test('Open Graph per kind: docs pages, the changelog and blog posts each have their own full tag set', () => {
  const docs = pages.filter((p) => /^\/docs\/[^/]+\/$/.test(p.path)).slice(0, 5);
  assert.ok(docs.length >= 3, 'found docs pages');
  const images = new Set();
  for (const d of docs) {
    const { html, image } = assertOwnCard(d.path, ['article:section']);
    assert.equal(metaContent(html, 'property', 'og:type'), 'article');
    assert.equal(image, `${SITE}/og${d.path.replace(/\/$/, '')}.png`, `${d.path}: its own share image`);
    images.add(image);
  }
  assert.equal(images.size, docs.length, 'every docs page has a different image');

  const changelog = assertOwnCard('/changelog/');
  assert.equal(changelog.image, `${SITE}/og/changelog.png`);
  assert.match(metaContent(changelog.html, 'property', 'og:title'), /Changelog/i);

  const posts = pages.filter((p) => /^\/blog\/[^/]+\/$/.test(p.path));
  assert.ok(posts.length >= 1, 'found blog posts');
  for (const p of posts) {
    const { html, h1, image } = assertOwnCard(p.path, ['article:published_time', 'article:modified_time', 'article:author']);
    assert.equal(metaContent(html, 'property', 'og:type'), 'article');
    assert.equal(decode(metaContent(html, 'property', 'og:title')), decode(h1), `${p.path}: og:title is the post title`);
    assert.equal(image, `${SITE}/og${p.path.replace(/\/$/, '')}.png`);
    // the share bar shares the canonical URL, and no script comes from another origin
    assert.match(html, new RegExp(`<section class="lw-share"[^>]*data-url="${SITE}${p.path}"`), `${p.path}: share bar for the canonical URL`);
    assert.match(html, /<script src="\/lw-share\.js" defer><\/script>/);
    assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//i);
  }
  // www has no social profiles yet: nothing in the footer
  for (const p of pages) assert.doesNotMatch(p.html, /lw-social--footer/, `${p.path}: no social links until the owner adds them`);
});

test('/lw-share.js is served as JavaScript', async () => {
  const r = await get('/lw-share.js');
  assert.equal(r.status, 200);
  assert.match(r.type, /javascript/);
  assert.match((r.text ?? r.buf.toString()), /lw:share/);
});

test('internal links and fragments resolve', () => {
  const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const broken = [];
  for (const page of pages) {
    for (const m of page.html.matchAll(/\shref="(#[^"]+)"/g)) if (!ids(page.html).has(decodeURIComponent(m[1].slice(1)))) broken.push(`${page.path} → ${m[1]}`);
    for (const [raw, path, hash] of links(page.html)) {
      const r = responses.get(path);
      if (!r || r.status >= 400) broken.push(`${page.path} → ${raw} (${r?.status})`);
      else if (r.status >= 300) broken.push(`${page.path} → ${raw} (redirects to ${r.location}: needs a trailing slash?)`);
      else if (hash && r.text && r.type.includes('text/html') && !ids(r.text).has(decodeURIComponent(hash.slice(1)))) broken.push(`${page.path} → ${raw} (missing fragment)`);
    }
  }
  assert.deepEqual(broken, []);
});

test('/sitemap.xml, the address crawlers and people guess, redirects to the sitemap index', async () => {
  const r = await get('/sitemap.xml');
  assert.equal(r.status, 301);
  assert.equal(new URL(r.location, SITE).pathname, '/sitemap-index.xml');
});

test('sitemap lists every indexable page and nothing else', () => {
  const index = responses.get('/sitemap-index.xml').text;
  const children = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(children.length >= 1);
  const listed = new Set();
  for (const child of children) for (const m of responses.get(new URL(child).pathname).text.matchAll(/<loc>([^<]+)<\/loc>/g)) listed.add(m[1]);
  const expected = new Set(pages.filter((p) => !p.notFound).map((p) => `${SITE}${p.path}`));
  assert.deepEqual([...expected].filter((u) => !listed.has(u)), [], 'pages missing from the sitemap');
  assert.deepEqual([...listed].filter((u) => !expected.has(u)), [], 'sitemap entries without a page');
});

test('sitemap lists page images with the image and video namespaces (spec 063)', () => {
  const child = responses.get('/sitemap-0.xml').text;
  assert.match(child, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
  assert.match(child, /xmlns:video="http:\/\/www\.google\.com\/schemas\/sitemap-video\/1\.1"/);
  const home = child.match(new RegExp(`<url><loc>${SITE}/</loc>.*?</url>`))?.[0] ?? '';
  assert.match(home, /<image:image><image:loc>https?:\/\/[^<]+<\/image:loc>/, 'the home page lists its images');
  const images = [...child.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) => m[1]);
  assert.ok(images.length >= 5, `only ${images.length} image entries`);
  for (const loc of images) assert.match(loc, /^https?:\/\//);
});

test('product videos: players that load nothing up front, VideoObjects and video sitemap entries', () => {
  const ld = (html) =>
    [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).filter((n) => n['@type'] === 'VideoObject');
  const players = (html) => [...html.matchAll(/<video\s[^>]*>/g)].map((m) => m[0]);
  for (const [path, count] of [['/', 2], ['/features/', 8], ['/tour/', 13]]) {
    const html = responses.get(path).text;
    const tags = players(html);
    assert.equal(tags.length, count, `${path}: ${tags.length} players`);
    for (const tag of tags) {
      assert.match(tag, /\scontrols[\s>]/, 'controls');
      assert.match(tag, /\spreload="none"/, 'preload none');
      assert.match(tag, /\splaysinline/, 'playsinline');
      assert.doesNotMatch(tag, /\sautoplay/, 'never autoplays');
      assert.match(tag, /\sdata-poster="[^"]+\.jpg"/, 'a poster, set near the viewport');
      assert.match(tag, /\saria-label="Video: [^"]+"/, 'named');
    }
    const objects = ld(html);
    assert.equal(objects.length, count, `${path}: ${objects.length} VideoObjects`);
    for (const o of objects) {
      assert.ok(o.name && o.description && o.thumbnailUrl && o.contentUrl, `${path}: VideoObject fields`);
      assert.match(o.uploadDate, /^2026-12-(17|24|25)$/);
      assert.match(o.duration, /^PT(\d+M)?(\d+S)?$/);
      assert.match(o.contentUrl, /^https?:\/\/.+\.mp4$/);
    }
  }
  assert.match(responses.get('/').text, /<a href="\/tour\/"[^>]*>Take the video tour →<\/a>/, 'the home section links to the tour');
  const child = responses.get('/sitemap-0.xml').text;
  for (const [path, count] of [['/', 2], ['/features/', 8], ['/tour/', 13]]) {
    const entry = child.match(new RegExp(`<url><loc>${SITE}${path}</loc>.*?</url>`))?.[0] ?? '';
    assert.equal((entry.match(/<video:video>/g) ?? []).length, count, `${path}: video sitemap entries`);
  }
  assert.match(child, /<video:content_loc>[^<]+video-overview-reel\.mp4<\/video:content_loc>/);
  assert.match(child, /<video:publication_date>2026-12-17<\/video:publication_date>/);
});

test('robots.txt, llms.txt, llms-full.txt and RSS', () => {
  const robots = responses.get('/robots.txt').text;
  assert.match(robots, /^User-agent: \*/m);
  assert.match(robots, new RegExp(`^Sitemap: ${SITE}/sitemap-index.xml$`, 'm'));

  const llms = responses.get('/llms.txt').text;
  assert.match(llms, /^# Loomwork\n\n> /);
  const docsPages = pages.filter((p) => p.path.startsWith('/docs/'));
  for (const d of docsPages) assert.ok(llms.includes(`(${SITE}${d.path})`), `llms.txt links ${d.path}`);
  for (const host of ['coffee', 'travel', 'restaurant', 'saas', 'agency', 'dj', 'launch']) assert.ok(llms.includes(`https://${host}.loomwork.link`), `llms.txt lists the ${host} demo`);
  assert.ok(llms.includes(`${SITE}/start/astro/`), 'llms.txt lists the quick starts');

  const full = responses.get('/llms-full.txt').text;
  for (const d of docsPages) assert.ok(full.includes(`URL: ${SITE}${d.path}`), `llms-full.txt includes ${d.path}`);
  assert.ok(full.includes('```bash'), 'code blocks kept as Markdown');

  const rss = responses.get('/rss.xml').text;
  assert.match(rss, /<rss[\s>]/);
  const posts = pages.filter((p) => /^\/blog\/[^/]+\/$/.test(p.path));
  assert.ok(posts.length >= 3, 'the blog posts come from the CMS');
  for (const p of posts) assert.ok(rss.includes(`<link>${SITE}${p.path}</link>`), `RSS has ${p.path}`);
});

/*
 * Brand voice: the site describes alternatives by category and never names
 * other CMS products. Matching is case-insensitive on everything served as text.
 * The patterns are stored rot13-encoded so this file doesn't name those products either.
 */
const rot13 = (text) =>
  text.replace(/[a-z]/gi, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
const DENYLIST = [
  '\\opbagragshy\\o', '\\ofnavgl\\.vb\\o', '\\ofnavgl (pzf|fghqvb)\\o', '\\ofgencv\\o', '\\ofgbeloybx\\o',
  '\\ocevfzvp\\o', '\\opbagragfgnpx\\o', '\\oqngb ?pzf\\o', '\\oultencu\\o', '\\otencu ?pzf\\o',
  '\\otubfg (pzf|ceb)\\o', '\\otubfg\\.bet\\o', '\\ojbeqcerff\\o', '\\oqehcny\\o', '\\owbbzyn\\o',
  '\\ocnlybnq ?pzf\\o', '\\oqverpghf\\o', '\\oxrlfgbar ?(wf|pzf)\\o', '\\ogvan ?pzf\\o', '\\oqrpnc\\o',
  '\\oargyvsl pzf\\o', '\\oo[h]gg[r]e ?pzf\\o', '\\ontvyvgl pzf\\o', '\\oxbagrag\\.nv\\o', '\\oxragvpb\\o',
  '\\ofvgrpber\\o', '\\orkcrevrapr znantre\\o', '\\ohzoenpb\\o', '\\opensg pzf\\o', '\\ofgngnzvp\\o',
  '\\oohvyqre\\.vb\\o', '\\opbfzvp ?wf\\o', '\\ojrosybj\\o', '\\ojvk\\o', '\\ofdhnerfcnpr\\o', '\\ozntabyvn pzf\\o',
  '\\ouhofcbg pzf\\o', '\\opbagragynlre\\o', '\\ofhcreqrfx\\o', '\\oncbfgebcur ?pzf\\o'
].map((pattern) => new RegExp(rot13(pattern), 'i'));

test('no other CMS products are named anywhere on the site', () => {
  const hits = [];
  for (const [path, r] of responses) {
    if (!r.text) continue;
    for (const re of DENYLIST) {
      const m = r.text.match(re);
      if (m) hits.push(`${path}: "${m[0]}"`);
    }
  }
  assert.deepEqual(hits, []);
});

test('the denylist check itself works', () => {
  assert.ok(DENYLIST.some((re) => re.test(rot13('Zvtengvat sebz Jbeqcerff'))));
  assert.ok(!DENYLIST.some((re) => re.test('a sanity check before you ship')));
});

test('keys and secrets never reach the browser', () => {
  for (const [path, r] of responses) {
    if (!r.text) continue;
    assert.ok(!r.text.includes(cms.token), `${path} contains the read key`);
    assert.ok(!r.text.includes(WEBHOOK_SECRET), `${path} contains the webhook secret`);
  }
});

// --- image lightbox --------------------------------------------------------------------------

/** The lightbox links of a page: { tag, href, dark, inner }. */
const lightboxLinks = (html) =>
  [...html.matchAll(/<a\s[^>]*\sdata-lightbox(?:[\s=>])[^>]*>([\s\S]*?)<\/a>/g)].map((m) => {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    return { tag, href: decode(attr(tag, 'href') ?? ''), dark: attr(tag, 'data-lightbox-dark'), inner: m[1] };
  });
const servedOk = (path) => responses.get(path)?.status === 200;

test('lightbox: diagrams and feature illustrations on /features/ enlarge to their SVG originals, per theme', () => {
  const links = lightboxLinks(responses.get('/features/').text);
  for (const name of ['architecture', 'forms-pipeline']) {
    const all = links.filter((x) => x.href === `/images/diagrams/${name}-light.svg`);
    assert.ok(all.length, `the ${name} diagram enlarges`);
    for (const l of all) {
      assert.equal(l.dark, `/images/diagrams/${name}-dark.svg`);
      assert.match(l.inner, /<img [^>]*alt="[^"]+"/);
      assert.equal(l.tag.match(/\sclass="/g).length, 1, 'one class attribute');
      assert.ok(servedOk(l.href) && servedOk(l.dark), `${l.href} and ${l.dark} are served`);
    }
    assert.ok(all.some((l) => /data-lightbox-caption="[^"]+"/.test(l.tag)), `the ${name} diagram has a caption`);
  }
  assert.ok(links.some((x) => x.href === '/images/features/environments-light.svg'), 'feature illustrations enlarge');
  // the architecture diagram is the hero too: a diagram enlarges even there
  assert.match(responses.get('/features/').text, /<a [^>]*class="lw-lightbox-link pic-zoom hero-art"/);
});

test('lightbox: how-it-works steps enlarge; the home hero and logos do not', () => {
  const home = responses.get('/').text;
  const links = lightboxLinks(home);
  for (const n of ['1-run', '2-model', '3-write', '4-deliver']) assert.ok(links.some((x) => x.href === `/images/how-it-works/step-${n}-light.svg`), `step ${n} enlarges`);
  assert.match(home, /<ol class="steps" data-lightbox-group/);
  for (const l of links) assert.doesNotMatch(l.inner, /hero-(light|dark)\.webp|framework-|logo|<svg/, `${l.href} is not a hero or logo`);
  for (const page of pages) {
    for (const l of lightboxLinks(page.html)) {
      assert.doesNotMatch(l.tag + l.inner, /fw-logo|framework-[a-z-]+-(light|dark)\.webp|class="(logo|mark)/, `${page.path}: logos never enlarge`);
      assert.match(l.inner, /<img /, `${page.path}: ${l.href} wraps an image`);
    }
  }
});

test('lightbox: every demo screenshot on /demos/ enlarges; the demo is one click away on the card', () => {
  const html = responses.get('/demos/').text;
  for (const host of ['coffee', 'travel', 'restaurant', 'saas', 'agency', 'dj', 'launch']) {
    const card = html.slice(html.indexOf(`id="${host}"`), html.indexOf('</li>', html.indexOf(`id="${host}"`) + 200));
    const [l] = lightboxLinks(card);
    assert.ok(l, `${host}: the screenshot enlarges`);
    assert.match(l.inner, /<img [^>]*alt="[^"]+"/);
    assert.match(l.tag, /data-lightbox-caption="[^"]+"/);
    if (l.href.startsWith('/')) assert.ok(servedOk(l.href), `${host}: ${l.href} is served`);
    assert.ok(card.includes(`href="https://${host}.loomwork.link"`), `${host}: still links the demo`);
  }
  assert.match(html, /class="grid grid-2 cards demo-cards" data-lightbox-group/);
});

test('lightbox: docs and blog bodies enlarge their Markdown images, and every page ships the viewer', async () => {
  for (const p of pages.filter((x) => x.path.startsWith('/docs/'))) assert.match(p.html, /class="prose" data-pagefind-body data-lightbox-scope/, `${p.path} scopes its body`);
  const post = pages.find((p) => /^\/blog\/[^/]+\/$/.test(p.path));
  assert.match(post.html, /class="rich" data-lightbox-scope/);
  const scripts = new Set();
  for (const p of pages.filter((x) => !x.notFound)) {
    const srcs = [...p.html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(srcs.length, `${p.path} has module scripts`);
    srcs.forEach((s) => scripts.add(s));
  }
  let found = false;
  for (const src of scripts) {
    const js = await (await fetch(`${site.base}${src}`)).text();
    if (js.includes('lw-lightbox') && js.includes('data-lightbox-dark')) found = true;
  }
  assert.ok(found, 'a page script mounts the lightbox and the theme sync');
});

test('blog posts link to the previous (older) and next (newer) post, and enlarge their images', () => {
  const posts = pages.filter((p) => /^\/blog\/[^/]+\/$/.test(p.path) && !p.notFound);
  assert.ok(posts.length >= 3);
  const navs = posts.map((p) => ({ path: p.path, html: p.html.match(/<nav class="post-nav" aria-label="More posts">[\s\S]*?<\/nav>/)?.[0] ?? '' }));
  for (const n of navs) assert.ok(n.html, `${n.path} has the post nav`);
  // every post but the newest has a next link, every post but the oldest a previous one: two ends, the rest both
  const prev = navs.filter((n) => /rel="prev"/.test(n.html));
  const next = navs.filter((n) => /rel="next"/.test(n.html));
  assert.equal(prev.length, posts.length - 1, 'one post (the oldest) has no previous');
  assert.equal(next.length, posts.length - 1, 'one post (the newest) has no next');
  const middle = navs.find((n) => /rel="prev"/.test(n.html) && /rel="next"/.test(n.html));
  assert.ok(middle, 'a post in the middle links both ways');
  assert.match(middle.html, /<a class="post-nav__link" href="\/blog\/[^"/]+\/" rel="prev">[\s\S]*Previous post/);
  assert.match(middle.html, /<a class="post-nav__link" href="\/blog\/[^"/]+\/" rel="next">[\s\S]*Next post/);
  // the links are real posts, and following prev then next comes back
  const target = middle.html.match(/href="([^"]+)" rel="prev"/)[1];
  const back = navs.find((n) => n.path === target);
  assert.ok(back?.html.includes(`href="${middle.path}" rel="next"`), 'previous and next are each other\'s inverse');
  for (const p of posts) {
    assert.match(p.html, /class="rich" data-lightbox-scope/, `${p.path}: the body is a lightbox scope`);
    if (/class="[^"]*post-art/.test(p.html)) assert.match(p.html, /<a [^>]*data-lightbox[^>]*class="lw-lightbox-link pic-zoom post-art"|<a [^>]*class="lw-lightbox-link pic-zoom post-art"[^>]*data-lightbox/, `${p.path}: the featured image enlarges`);
  }
});

// --- conversion pages ------------------------------------------------------------------------

test('the demo gallery shows all seven demos with their framework, live link and source', () => {
  const html = responses.get('/demos/').text;
  const demos = { coffee: 'Next.js', travel: 'Astro', restaurant: 'Nuxt', saas: 'SvelteKit', agency: 'ASP.NET Core', dj: 'SvelteKit', launch: 'Astro' };
  for (const [host, fw] of Object.entries(demos)) {
    assert.ok(html.includes(`href="https://${host}.loomwork.link"`), `links ${host}.loomwork.link`);
    const card = html.slice(html.indexOf(`id="${host}"`), html.indexOf('</li>', html.indexOf(`id="${host}"`)));
    assert.ok(card.includes(fw), `${host} is on ${fw}`);
    assert.match(card, /<img [^>]*alt="[^"]+"/, `${host} has a picture`);
  }
  assert.match(html, /Halcyon Hart/);
  assert.match(html, /Volta One/);
  assert.match(html, /github\.com\/sirforce\/loomwork\/tree\/main\/starters\/sveltekit/);
});

test('quick starts have copy-ready commands and the matching demo', () => {
  const html = responses.get('/start/nuxt/').text;
  assert.match(html, /npx create-loomwork-site \.\.\/my-site --framework nuxt --sample harbor-table --yes/);
  assert.match(html, /pnpm demo harbor-table/);
  assert.ok(html.includes('https://restaurant.loomwork.link'), 'links the matching demo');
  assert.match(responses.get('/start/aspnetcore/').text, /dotnet run --project src\/Loomwork\.Starter/);
});

test('calls to action are tracked as conversion events', () => {
  const home = responses.get('/').text;
  assert.match(home, /href="\/start\/nextjs\/"[^>]*data-track="cta_start"[^>]*data-track-props="\{&quot;framework&quot;:&quot;nextjs&quot;\}"/);
  assert.match(home, /href="\/demos\/"[^>]*data-track="cta_demos"/);
  assert.match(home, /href="https:\/\/github\.com\/sirforce\/loomwork"[^>]*data-track="cta_star"/);
  assert.match(responses.get('/samples/').text, /data-track="sample_download"/);
});

test('"Try the CMS" shows the visitor login from the environment', () => {
  const home = responses.get('/').text;
  assert.ok(home.includes('demo@loomwork.link'));
  assert.ok(home.includes(VISITOR_PASSWORD));
  assert.ok(home.includes('https://cms.loomwork.link'));
});

test('the footer has the newsletter, the credits and the privacy and contact links', () => {
  const html = responses.get('/docs/quick-start/').text;
  assert.match(html, /<lw-form[^>]*data-form="[^"]*newsletter/);
  for (const [href, label] of [
    ['/built-with-loomwork/', 'Built with Loomwork'],
    ['https://github.com/sirforce/loomwork', 'Source code (AGPL-3.0)'],
    ['https://brentferree.com/loomwork', 'Made by Brent Ferree'],
    ['/contact/', 'Contact'],
    ['/privacy/', 'Privacy'],
  ]) {
    assert.ok(html.includes(`href="${href}"`) && html.includes(`>${label}</a>`), `footer links ${label}`);
  }
  assert.match(responses.get('/blog/').text, /id="lw-s-1-email"|newsletter/);
});

test('the changelog and roadmap are built from the repository', () => {
  const changelog = responses.get('/changelog/').text;
  assert.match(changelog, /<h1[^>]*>Changelog<\/h1>/);
  assert.match(changelog, /Spec 053/);
  assert.equal((changelog.match(/<h1[\s>]/g) ?? []).length, 1, 'the changelog page has one h1');
  assert.doesNotMatch(changelog, /Spec Implementation Tracking|Follow TDD/, 'no contributor process section on the public page');
  assert.doesNotMatch(changelog, /href="http:\/\/(www\.)?loomwork\.link/, 'links to our own site use https');
  const roadmap = responses.get('/roadmap/').text;
  assert.match(roadmap, /Implemented/);
  assert.match(roadmap, /SEO, Social Sharing, Structured Data and AEO/);
  assert.match(roadmap, /In progress|Planned/);
  assert.doesNotMatch(roadmap, /<strong>Spec \d{3}/, 'spec titles do not repeat their number');
  assert.doesNotMatch(roadmap, /Open Source Launch Roadmap/, 'the planning document is not listed as a feature');
  assert.doesNotMatch(roadmap, /: - |; - /, 'no Markdown list dashes in summaries');
});

test('sample downloads: index.json describes every package (spec 058 §4)', async () => {
  const index = JSON.parse(responses.get('/samples/index.json').text);
  assert.equal(index.format, 'loomwork-samples-index');
  const sets = index.samples.map((s) => s.set);
  for (const set of ['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio', 'loomwork-site']) assert.ok(sets.includes(set), set);
  for (const s of index.samples) {
    for (const k of ['name', 'set', 'description', 'starter', 'counts', 'size', 'preview_image', 'sha256']) assert.ok(s[k] !== undefined && s[k] !== null && s[k] !== '', `${s.set}.${k}`);
    assert.equal(responses.get(s.url)?.status, 200, `${s.url} is served`);
    assert.equal((await get(s.preview_image, 'HEAD')).status, 200, `${s.preview_image} is served`);
  }
  const own = index.samples.find((s) => s.set === 'loomwork-site');
  const buf = Buffer.from(await (await fetch(`${site.base}${own.url}`)).arrayBuffer());
  assert.equal(buf.length, own.size);
  assert.equal(createHash('sha256').update(buf).digest('hex'), own.sha256);
  assert.equal(JSON.parse(buf.toString('utf8')).format, 'loomwork-package');
});

// --- launch features --------------------------------------------------------------------------

test('analytics config and the privacy page follow the environment', async () => {
  const config = await (await fetch(`${site.base}/api/site-config`)).json();
  assert.equal(config.analytics.posthog.key, 'phc_testprojectkey0123456789');
  assert.equal(config.analytics.site, 'www');
  assert.match(responses.get('/privacy/').text, /PostHog/);
  assert.match(responses.get('/privacy/').text, /one-way hash of your IP address and browser string/);
  assert.match(responses.get('/privacy/').text, /salt that changes every day/);
  assert.match(responses.get('/privacy/').text, /info@loomwork\.link/);
});

test('forms post through the site to the CMS with the server-held key', async () => {
  const def = await (await fetch(`${site.base}/api/forms/newsletter`)).json();
  assert.equal(def.ok, true);
  assert.ok(def.form.definition.fields.some((f) => f.key === 'consent'), 'the CMS newsletter definition');
  const res = await fetch(`${site.base}/api/forms/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 (Visitor)' },
    body: JSON.stringify({ answers: { name: 'Ada', email: 'ada@example.com', topic: 'question', message: 'Hello' }, page_url: `${SITE}/contact/`, website: '' }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  const sub = cms.state.submissions.at(-1);
  assert.equal(sub.form, 'contact');
  assert.equal(sub.body.answers.email, 'ada@example.com');
  // Platform-derived visitor IP (X-Loomwork-Visitor-IP / X-Forwarded-For), not a left-most spoof alone.
  assert.ok(sub.forwardedFor, 'visitor IP forwarded to the CMS');
  assert.equal(sub.visitorUserAgent, 'Mozilla/5.0 (Visitor)');
});

test('form funnel events (view, start) are forwarded to the CMS', async () => {
  const res = await fetch(`${site.base}/api/forms/newsletter/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'view' }) });
  assert.equal(res.status, 202);
  assert.deepEqual(cms.state.events.at(-1), { form: 'newsletter', type: 'view' });
  const bad = await fetch(`${site.base}/api/forms/newsletter/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'nope' }) });
  assert.equal(bad.status, 400);
});

// --- the CMS behind the site --------------------------------------------------------------------

const sign = (body, secret = WEBHOOK_SECRET) => {
  const ts = Math.floor(Date.now() / 1000);
  return { 'content-type': 'application/json', 'x-cms-timestamp': String(ts), 'x-cms-signature': `sha256=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}` };
};
const revalidate = async (secret) => {
  const body = JSON.stringify({ event: 'page.published', data: { slug: 'home', page_type: 'home' } });
  return fetch(`${site.base}/api/revalidate`, { method: 'POST', headers: sign(body, secret), body });
};
const h1 = async (path) => (await (await fetch(`${site.base}${path}`)).text()).match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];

test('content is cached, and a signed webhook makes the next request fresh', async () => {
  const before = await h1('/');
  cms.patchPage('home', 'home', { headline: 'A freshly published headline' });
  assert.equal(await h1('/'), before, 'served from the cache until revalidation');
  assert.equal((await revalidate('not-the-secret')).status, 401);
  assert.equal(await h1('/'), before);
  const res = await revalidate();
  assert.equal(res.status, 200);
  assert.equal(await h1('/'), 'A freshly published headline');
});

test('when the CMS goes down, the last good copy is served', async () => {
  cms.setDown(true);
  try {
    assert.equal((await revalidate()).status, 200); // everything stale, the CMS unreachable
    const res = await fetch(`${site.base}/features/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<h1[^>]*>Everything you need/);
    assert.match(site.log(), /serving the last good copy/);
  } finally {
    cms.setDown(false);
  }
});

test('a fresh server that cannot reach the CMS fails loudly, and the docs keep working', async () => {
  const lonely = await startSite(PORT_BASE + 5, { LOOMWORK_API_URL: `http://127.0.0.1:${PORT_BASE + 9}`, LOOMWORK_READ_TOKEN: cms.token });
  const res = await fetch(`${lonely.base}/`);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '60');
  assert.match(await res.text(), /Content temporarily unavailable/);
  assert.match(lonely.log(), /could not be reached for "page:home\/home"/);
  assert.equal((await fetch(`${lonely.base}/docs/quick-start/`)).status, 200);
  assert.equal((await fetch(`${lonely.base}/privacy/`)).status, 200);
});

test('code samples use a dark theme whose comments meet AA contrast', () => {
  // github-dark's comment colour (#6A737D) measures 3.86:1 on the site's code background
  for (const { path, html } of pages) assert.doesNotMatch(html, /--shiki-dark:#6A737D/i, `${path} uses the low-contrast dark code theme`);
});

test('the home hero image loads eagerly at high priority and reserves its space', () => {
  const html = pages.find((p) => p.path === '/').html;
  const hero = html.slice(html.indexOf('class="hero'), html.indexOf('</section>', html.indexOf('class="hero')));
  const imgs = [...hero.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(imgs.length > 0, 'no hero image');
  for (const img of imgs) {
    assert.doesNotMatch(img, /loading="lazy"/, `lazy hero image: ${img.slice(0, 120)}`);
    assert.match(img, /fetchpriority="high"/);
    assert.match(img, /width="\d+"/);
    assert.match(img, /height="\d+"/);
  }
});

test('links to the live demos open in a new tab, with noopener', () => {
  const NOT_DEMOS = /^https?:\/\/(www|cms|api)\.loomwork\.link/;
  let seen = 0;
  for (const { path, html } of pages) {
    for (const [a] of html.matchAll(/<a\b[^>]*href="https?:\/\/[a-z]+\.loomwork\.link[^"]*"[^>]*>/g)) {
      const href = a.match(/href="([^"]+)"/)[1];
      if (NOT_DEMOS.test(href) || !/data-track="cta_demos"|class="btn/.test(a)) continue;
      seen++;
      assert.match(a, /target="_blank"/, `${path}: ${a.slice(0, 140)}`);
      assert.match(a, /rel="noopener(?: noreferrer)?"/, `${path}: ${a.slice(0, 140)}`);
    }
  }
  assert.ok(seen > 0, 'no demo links found');
});

test('"Built with Loomwork" leads to the page about how this site runs on Loomwork', () => {
  const home = pages.find((p) => p.path === '/').html;
  assert.match(home, /<a[^>]*href="\/built-with-loomwork\/"[^>]*>Built with Loomwork</);
  const page = pages.find((p) => p.path === '/built-with-loomwork/');
  assert.ok(page, 'no /built-with-loomwork/ page');
  assert.match(page.html, /This website runs on Loomwork/);
  assert.match(page.html, /href="\/samples\/"/);
});
