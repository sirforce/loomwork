/**
 * A browser context for recording: signed in from a storage state (no login form on screen), at
 * 1280×720 CSS pixels × 1.5 (1920×1080 frames).
 *
 * When the showcase runs in remote-preview mode (`pnpm showcase:local --public=...`), the Admin UI and the sites
 * are built with public tunnel URLs. Requests to those origins are answered from the matching localhost port
 * instead, so everything recorded stays on the local stack and nothing goes through the tunnels. The mapping
 * comes from SHOWCASE_PUBLIC_MAP (`https://a.example=http://localhost:3971,...`) or from the generated
 * `.showcase/ngrok.yml` (public URL + upstream port of each endpoint).
 */
import { chromium } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { HERE, VIEWPORT, SCALE } from './config.mjs';

function showcaseFile(name) {
  const dirs = [process.env.SHOWCASE_DIR, resolve(HERE, '../../../../.showcase')];
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    dirs.push(resolve(common, '..', '.showcase'));
  } catch {
    /* not a git checkout */
  }
  const d = dirs.find((x) => x && existsSync(resolve(x, name)));
  return d ? resolve(d, name) : null;
}

/** Public origin → local origin. */
export function publicMap() {
  const map = new Map();
  if (process.env.SHOWCASE_PUBLIC_MAP) {
    for (const pair of process.env.SHOWCASE_PUBLIC_MAP.split(',')) {
      const [from, to] = pair.split('=');
      if (from && to) map.set(new URL(from).origin, new URL(to).origin);
    }
    return map;
  }
  const file = showcaseFile('ngrok.yml');
  if (!file) return map;
  // Only the public URL and the upstream port of each endpoint are read (never the auth token)
  const text = readFileSync(file, 'utf8');
  // Each endpoint/tunnel block (indented two spaces) has a public URL or domain and an upstream port
  for (const block of text.split(/\n(?=  (?:- |[a-z0-9_-]+:\s*$))/im)) {
    const host = /(?:url|domain):\s*(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\s*$/im.exec(block)?.[1];
    const port = /(?:url|addr):\s*(?:https?:\/\/(?:localhost|127\.0\.0\.1):)?(\d{2,5})\s*$/im.exec(block)?.[1];
    if (host && port) map.set(`https://${host}`, `http://localhost:${port}`);
  }
  return map;
}

/**
 * Text shown on screen uses the showcase's production host names (coffee.loomwork.link, cms.loomwork.link, ...)
 * instead of the tunnel or localhost addresses the local stack happens to run on. Pairs of [shown, replacement].
 */
export function displayHosts(map = publicMap()) {
  const names = ['api', 'cms', 'media', 'www', 'coffee', 'travel', 'restaurant', 'saas', 'agency', 'dj', 'launch'];
  const pairs = [];
  for (const from of map.keys()) {
    const host = new URL(from).host;
    const name = names.find((n) => host.split('.')[0] === n || host.split('.')[0].endsWith(`-${n}`));
    if (name) pairs.push([host, `${name}.loomwork.link`]);
  }
  return pairs;
}

const DISPLAY_SCRIPT = (pairs) => `(() => {
  const pairs = ${JSON.stringify(pairs)};
  if (!pairs.length) return;
  const fix = (node) => {
    let v = node.nodeValue, changed = false;
    for (const [a, b] of pairs) if (v.includes(a)) { v = v.split(a).join(b); changed = true; }
    if (changed) node.nodeValue = v;
  };
  const walk = (root) => {
    if (root.nodeType === 3) return fix(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) fix(n);
  };
  const start = () => {
    walk(document.documentElement);
    new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') fix(m.target); else m.addedNodes.forEach(walk); } })
      .observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  };
  if (document.documentElement) start(); else addEventListener('DOMContentLoaded', start);
})();`;

let cachedMap;
export async function newBrowser() {
  return chromium.launch({ args: ['--hide-scrollbars', '--font-render-hinting=none'] });
}

/**
 * New recording context. `storageState` from lib/session signIn(); `viewport` overrides the 1280×720 default.
 */
export async function newContext(browser, { storageState, viewport = VIEWPORT, scale = SCALE, reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({
    storageState,
    viewport,
    deviceScaleFactor: scale,
    reducedMotion,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'America/New_York',
  });
  cachedMap ??= publicMap();
  await ctx.addInitScript(DISPLAY_SCRIPT(displayHosts(cachedMap)));
  for (const [from, to] of cachedMap) {
    await ctx.route(`${from}/**`, async (route) => {
      const req = route.request();
      const local = to + req.url().slice(from.length);
      const origin = req.headers()['origin'];
      if (req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: cors(origin, req) });
      }
      try {
        const res = await route.fetch({ url: local, maxRedirects: 0 });
        const headers = { ...res.headers(), ...(origin ? cors(origin, req) : {}) };
        // Redirects to the local origin are sent back as public URLs, so the page keeps one origin
        if (headers.location) headers.location = headers.location.replace(to, from);
        await route.fulfill({ response: res, headers });
      } catch {
        await route.abort().catch(() => {});
      }
    });
  }
  // Nothing outside the stack: analytics, fonts and embeds from other hosts are blocked
  await ctx.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => {
    const u = new URL(route.request().url());
    if (cachedMap.has(u.origin) || /challenges\.cloudflare\.com$/.test(u.hostname)) return route.fallback();
    return route.abort();
  });
  return ctx;
}

function cors(origin, req) {
  return {
    'access-control-allow-origin': origin ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
    vary: 'Origin',
  };
}
