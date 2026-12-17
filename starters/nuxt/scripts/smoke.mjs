#!/usr/bin/env node
/**
 * Smoke test against a running Loomwork API (the demo: `pnpm demo` in the repo root).
 *
 *   node scripts/smoke.mjs            # starts the built server on PORT (default 4200), tests it, stops it
 *   BASE_URL=http://localhost:4200 node scripts/smoke.mjs   # tests an already running site
 *
 * Settings come from the environment, falling back to the repo's .env.demo.
 * Checks home, a landing page, the blog index, a post, FAQ, contact (and its form), /privacy, the footer links, a generic
 * collection page, a localized home, robots.txt, sitemap.xml and llms.txt:
 * status 200, <title>, canonical, og:image, JSON-LD that parses and has @type,
 * and that the preview (write) key appears nowhere in HTML, JS or the build.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const START = process.env.SMOKE_START ?? 'node .output/server/index.mjs';
const BUILD_DIRS = (process.env.SMOKE_BUILD_DIRS ?? '.output').split(',');

// Environment: .env.demo from the repo root (or LOOMWORK_ENV_FILE) fills anything unset.
const demo = join(root, '../../.env.demo');
for (const file of [demo, process.env.LOOMWORK_ENV_FILE].filter(Boolean)) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const port = Number(process.env.PORT ?? 4200);
const base = (process.env.BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const writeKey = process.env.LOOMWORK_PREVIEW_TOKEN;

let server;
const failures = [];
const check = (ok, msg) => {
  if (!ok) failures.push(msg);
  console.log(`${ok ? '  ok ' : 'FAIL '} ${msg}`);
};

async function up() {
  try {
    return (await fetch(`${base}/robots.txt`)).ok;
  } catch {
    return false;
  }
}

if (!process.env.BASE_URL) {
  if (!process.env.LOOMWORK_API_URL) {
    console.error('LOOMWORK_API_URL is not set and no .env.demo was found. Run `pnpm demo` in the repo root first.');
    process.exit(1);
  }
  server = spawn(START, {
    cwd: root,
    shell: true,
    env: { ...process.env, PORT: String(port), SITE_URL: process.env.SITE_URL ?? base, LOOMWORK_PREVIEW_SECRET: process.env.LOOMWORK_PREVIEW_SECRET ?? 'smoke-secret' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
}

try {
  if (!(await up())) throw new Error(`${base} is not reachable`);
  const get = async (path) => {
    const res = await fetch(`${base}${path}`, { redirect: 'manual' });
    // Framework hydration markers (<!--[-->) are stripped so links read as plain HTML.
    return { status: res.status, text: (await res.text()).replace(/<!--[\s\S]*?-->/g, ''), type: res.headers.get('content-type') ?? '' };
  };
  const attr = (html, re) => re.exec(html)?.[1];
  const scripts = new Set();

  async function page(label, path) {
    const { status, text } = await get(path);
    check(status === 200, `${label} ${path}: 200 (got ${status})`);
    if (status !== 200) return text;
    const head = text.slice(0, text.indexOf('</head>'));
    check(/<title>[^<]+<\/title>/.test(head), `${label}: <title>`);
    check(/<link[^>]+rel="canonical"[^>]+href="https?:\/\/[^"]+"/.test(head), `${label}: canonical`);
    check(/<meta[^>]+property="og:image"[^>]+content="https?:\/\/[^"]+"/.test(head), `${label}: og:image`);
    const blocks = [...text.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    let valid = blocks.length > 0;
    for (const b of blocks) {
      try {
        const node = JSON.parse(b);
        if (!(Array.isArray(node) ? node.every((n) => n['@type']) : node['@type'])) valid = false;
      } catch {
        valid = false;
      }
    }
    check(valid, `${label}: ${blocks.length} JSON-LD block(s) parse and have @type`);
    if (writeKey) check(!text.includes(writeKey), `${label}: no write key in HTML`);
    // Every JavaScript file the page references (absolute or relative), resolved against the page URL.
    for (const m of text.matchAll(/["'`]((?:\.{1,2}\/|\/)[^"'`\s]*\.m?js)["'`]/g)) scripts.add(new URL(m[1], `${base}${path}`).pathname);
    return text;
  }

  const home = await page('home', '/');
  const navLinks = [...(home.match(/<nav[^>]*class="site-nav"[\s\S]*?<\/nav>/)?.[0] ?? '').matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]*)</g)].map((m) => ({ href: m[1], text: m[2].trim() }));
  const find = (re) => navLinks.find((l) => re.test(l.text))?.href;
  const faq = find(/^faq$/i);
  const contact = find(/^contact$/i);
  const blog = navLinks.find((l) => /^\/[a-z-]+$/.test(l.href) && /(blog|journal|news|stories)/i.test(l.text))?.href;
  const landing = navLinks.find((l) => l.href !== '/' && ![faq, contact, blog].includes(l.href) && !/^\/[a-z]{2}$/.test(l.href))?.href;

  if (landing) await page('landing page', landing);
  else check(false, 'landing page: found in navigation');
  const blogHtml = blog ? await page('blog index', blog) : (check(false, 'blog: found in navigation'), '');
  const post = attr(blogHtml, /<a[^>]*href="([^"]+)"[^>]*class="card-link"/) ?? attr(blogHtml, /class="card-link"[^>]*href="([^"]+)"/);
  if (post) await page('post', post);
  else check(false, 'post: found on blog index');
  if (faq) await page('FAQ', faq);
  else check(false, 'FAQ: found in navigation');
  if (contact) await page('contact', contact);
  else check(false, 'contact: found in navigation');

  // Launch pages (spec 052): /contact always has a form posting to this site, /privacy always exists,
  // and every page links to Loomwork, the source and the author. Read-only: nothing is submitted.
  const contactPage = await get('/contact');
  check(contactPage.status === 200, `/contact: 200 (got ${contactPage.status})`);
  check(/<form[^>]*class="contact-form"/.test(contactPage.text) && /id="lwf-contact-email"/.test(contactPage.text), '/contact: renders the contact form');
  check(/name="website"/.test(contactPage.text), '/contact: has the honeypot field');
  if (process.env.LOOMWORK_DEMO === 'true') check(/go to the Loomwork team/.test(contactPage.text), '/contact: says messages go to the Loomwork team');
  const privacyRes = await fetch(`${base}/privacy`);
  const privacy = await privacyRes.text();
  check(privacyRes.status === 200 && /<h1>Privacy<\/h1>/.test(privacy), '/privacy: 200 with a Privacy heading');
  check(privacy.includes('info@loomwork.link') && /12 months/.test(privacy), '/privacy: contact address and retention');
  check(!privacyRes.headers.get('set-cookie'), '/privacy: sets no cookies');
  for (const href of ['https://www.loomwork.link', 'https://github.com/sirforce/loomwork', 'https://brentferree.com/loomwork'])
    check(home.includes(`href="${href}"`), `footer links to ${href}`);
  if (process.env.LOOMWORK_DEMO === 'true') check(/role="note"[\s\S]{0,200}Demo site\./.test(home), 'demo banner on the home page');

  // A collection item with its own route, from the child sitemaps.
  const index = await get('/sitemap.xml');
  check(index.status === 200 && index.text.includes('<sitemapindex'), 'sitemap.xml: sitemap index');
  const children = [...index.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  const collectionMap = children.find((p) => !/\/(pages|posts)\.xml$/.test(p));
  if (collectionMap) {
    const child = await get(collectionMap);
    check(child.status === 200, `child sitemap ${collectionMap}: 200`);
    const loc = /<loc>([^<]+)<\/loc>/.exec(child.text)?.[1];
    if (loc) await page('collection item', new URL(loc).pathname);
  } else check(false, 'a collection child sitemap exists');

  const locales = [...home.matchAll(/<a[^>]*href="(\/[a-z]{2})"[^>]*hreflang="([a-z]{2})"/g)].map((m) => m[1]);
  if (locales.length) await page('localized home', locales[0]);
  else console.log('  --  no non-default locale on this site');

  const robots = await get('/robots.txt');
  check(robots.status === 200 && /user-agent/i.test(robots.text), 'robots.txt: 200 with User-agent');
  const llms = await get('/llms.txt');
  check(llms.status === 200 && llms.text.startsWith('#'), 'llms.txt: 200, Markdown');
  const rss = await get('/rss.xml');
  check(rss.status === 200 && rss.text.includes('<rss'), 'rss.xml: 200');

  if (writeKey) {
    for (const s of scripts) {
      const { text } = await get(s);
      if (text.includes(writeKey)) check(false, `no write key in ${s}`);
    }
    check(true, `no write key in ${scripts.size} script(s)`);
    let leaked = null;
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        const st = statSync(p);
        if (st.isDirectory()) walk(p);
        else if (st.size < 20_000_000 && readFileSync(p, 'utf8').includes(writeKey)) leaked = p;
      }
    };
    for (const d of BUILD_DIRS) if (existsSync(join(root, d))) walk(join(root, d));
    check(!leaked, `no write key in the build output${leaked ? ` (found in ${leaked})` : ''}`);
  }
} catch (e) {
  check(false, String(e?.message ?? e));
} finally {
  server?.kill();
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll smoke checks passed');
process.exit(failures.length ? 1 : 0);
