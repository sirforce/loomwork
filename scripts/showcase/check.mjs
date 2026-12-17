#!/usr/bin/env node
/**
 * pnpm showcase:check: smoke checks for the loomwork.link showcase (spec 058 §6).
 *
 * For every host in scripts/showcase/showcase.json: health, TLS, the demo banner, robots.txt and the sitemap;
 * the apex redirect (http://loomwork.link/x → 301 https://www.loomwork.link/x); a contact form submission and a
 * test-mode checkout session through the API when keys are given.
 *
 *   pnpm showcase:check                   the live hosts (https)
 *   pnpm showcase:check --local           the local showcase stack (pnpm showcase:local): http://localhost ports,
 *                                         no TLS or apex checks, keys from .showcase/local.env when present
 *   pnpm showcase:check --skip-optional   leave out optional demo tenants (their sample sets may not exist yet)
 *   pnpm showcase:check --json            machine-readable results
 *
 * Environment (all optional):
 *   SHOWCASE_ONLY                  comma-separated hosts or Railway service names to check (others are left out)
 *   SHOWCASE_CHECK_FORM_KEY        read key of the environment that receives the contact form check
 *   SHOWCASE_CHECK_TURNSTILE_TOKEN Turnstile token to send with it (only useful with Cloudflare's test secret)
 *   SHOWCASE_CHECK_COMMERCE_KEY    read key of a commerce-enabled environment for the checkout check
 *   SHOWCASE_CHECK_SKU             sku to buy (default: the first in-stock variant from /v2/commerce/products/)
 *   SHOWCASE_CHECK_PROVIDER        provider to use (default: the first enabled one from the quote)
 *
 * Exits 1 when any check fails. Keys are sent in the Authorization header, never in URLs, and are redacted
 * from every line of output.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

/** Column order in the table. */
export const CHECKS = ['health', 'tls', 'banner', 'robots', 'sitemap', 'form', 'checkout', 'redirect'];

/** Ports used by `pnpm showcase:local` when the manifest does not name them. */
export const LOCAL_DEFAULTS = {
  api_port: 3970,
  admin_port: 3971,
  sites: { www: 4500, coffee: 4501, travel: 4502, restaurant: 4503, saas: 4504, agency: 4505, dj: 4506, launch: 4507 },
};

const KEY_RE = /cms_(read|write)_[0-9a-f]{32}/g;

/** Hide API keys in any text. */
export function redact(text) {
  return String(text ?? '').replace(KEY_RE, (_m, kind) => `cms_${kind}_[redacted]`);
}

export function parseArgs(argv) {
  const out = { json: false, local: false, skipOptional: false, help: false };
  for (const a of argv) {
    if (a === '--json') out.json = true;
    else if (a === '--local') out.local = true;
    else if (a === '--skip-optional') out.skipOptional = true;
    else if (a === '-h' || a === '--help') out.help = true;
    else throw new Error(`Unknown option: ${a}`);
  }
  return out;
}

/** KEY=value lines (optionally `export KEY=...`, quoted values); comments and malformed lines are ignored. */
export function parseEnvFile(text) {
  const env = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

/**
 * The hosts to check: the API, the Admin UI, then one per tenant (the Loomwork tenant is the website).
 * Each target: { host, kind: 'api'|'admin'|'website'|'site', base, service, starter, demo, optional }.
 */
export function resolveTargets({ manifest, env = {}, local = false, skipOptional = false }) {
  const hosts = manifest.hosts ?? {};
  const loc = { ...LOCAL_DEFAULTS, ...(manifest.local ?? {}) };
  const base = (host, port) => (local ? `http://localhost:${port}` : `https://${host}`);

  const targets = [
    { host: hosts.api, kind: 'api', service: 'api', base: base(hosts.api, loc.api_port), demo: false, optional: false },
    { host: hosts.admin, kind: 'admin', service: 'admin', base: base(hosts.admin, loc.admin_port), demo: false, optional: false },
  ];
  const tenants = manifest.tenants ?? [];
  if (hosts.website && !tenants.some((t) => t.host === hosts.website)) {
    targets.push({ host: hosts.website, kind: 'website', service: 'website', starter: 'website', base: base(hosts.website, LOCAL_DEFAULTS.sites.www), demo: false, optional: false });
  }
  for (const t of tenants) {
    const website = t.host === hosts.website || t.service === 'website';
    // The website is always deployed; "optional" on its tenant only means the sample package may be missing.
    if (skipOptional && t.optional && !website) continue;
    const port = t.local_port ?? LOCAL_DEFAULTS.sites[t.site_id];
    targets.push({
      host: t.host,
      kind: website ? 'website' : 'site',
      service: t.service,
      starter: t.starter,
      base: base(t.host, port),
      demo: Boolean(t.demo),
      optional: Boolean(t.optional),
    });
  }

  const only = String(env.SHOWCASE_ONLY ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return only.length ? targets.filter((t) => only.includes(t.host) || only.includes(t.service)) : targets;
}

// --- HTTP helpers -------------------------------------------------------------------------------------------

class NetworkError extends Error {}

async function request(fetchFn, url, init = {}, timeoutMs = 15000) {
  const opts = { redirect: 'follow', ...init };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opts.signal = AbortSignal.timeout(timeoutMs);
  let res;
  try {
    res = await fetchFn(url, opts);
  } catch (e) {
    throw new NetworkError(e?.cause?.message || e?.message || String(e));
  }
  const text = await res.text().catch(() => '');
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, text, json };
}

const authHeaders = (key, extra = {}) => ({ authorization: `Bearer ${key}`, accept: 'application/json', ...extra });
const jsonPost = (key, body) => ({
  method: 'POST',
  headers: authHeaders(key, { 'content-type': 'application/json' }),
  body: JSON.stringify(body),
});
const errorText = (r) => {
  const e = r.json?.error;
  return e ? `${r.status} ${e.code ?? ''} ${e.message ?? ''}`.trim() : `${r.status}`;
};

// --- checks ------------------------------------------------------------------------------------------------

/** Robots, sitemap (from the robots.txt Sitemap line, read on this target's origin) and health for a site. */
async function siteChecks(t, ctx, add) {
  const robots = await ctx.get(`${t.base}/robots.txt`);
  add('robots', robots.status === 200 ? 'ok' : 'fail', robots.status === 200 ? '' : `GET /robots.txt → ${robots.status}`);

  if (t.starter === 'aspnetcore') {
    const h = await ctx.get(`${t.base}/healthz`);
    add('health', h.status === 200 ? 'ok' : 'fail', h.status === 200 ? '/healthz' : `GET /healthz → ${h.status}`);
  } else {
    add('health', robots.status === 200 ? 'ok' : 'fail', robots.status === 200 ? '/robots.txt' : `GET /robots.txt → ${robots.status}`);
  }

  let path = '/sitemap.xml';
  const line = robots.status === 200 ? /^\s*sitemap:\s*(\S+)/im.exec(robots.text) : null;
  if (line) {
    try {
      const u = new URL(line[1], t.base);
      path = u.pathname + u.search;
    } catch {
      /* keep the default */
    }
  }
  const sm = await ctx.get(`${t.base}${path}`);
  const isSitemap = sm.status === 200 && /<(urlset|sitemapindex)[\s>]/.test(sm.text);
  add('sitemap', isSitemap ? 'ok' : 'fail', isSitemap ? path : `GET ${path} → ${sm.status}${sm.status === 200 ? ' (no <urlset> or <sitemapindex>)' : ''}`);

  if (t.demo) {
    const home = await ctx.get(`${t.base}/`);
    // The compact demo bar (spec 052 revision); older starters used demo-banner
    const banner = home.status === 200 && /class="[^"]*\bdemo-(bar|banner)\b/.test(home.text);
    add('banner', banner ? 'ok' : 'fail', banner ? '' : home.status === 200 ? 'no demo bar (class="demo-bar") on the home page' : `GET / → ${home.status}`);
  }
}

/** Harmless answers for a form's required fields (except those named in `skip`). */
export function sampleAnswers(fields, skip = []) {
  const out = {};
  const today = new Date().toISOString().slice(0, 10);
  for (const f of fields) {
    if (!f?.required || !f.key || skip.includes(f.key)) continue;
    const first = f.options?.[0]?.value;
    const min = f.min ?? f.validation?.min ?? 1;
    const value = {
      email: 'showcase-check@loomwork.link',
      phone: '+1 555 0100',
      url: 'https://www.loomwork.link/',
      number: min,
      rating: 1,
      nps: 10,
      scale: min,
      date: today,
      time: '12:00',
      yes_no: true,
      consent: true,
      single_choice: first,
      dropdown: first,
      multi_choice: first === undefined ? undefined : [first],
      name: 'Showcase check',
      short_text: 'Showcase check',
      long_text: 'Automated pnpm showcase:check submission. Safe to delete.',
    }[f.type];
    if (value !== undefined) out[f.key] = value;
  }
  return out;
}

async function formCheck(api, ctx, add) {
  const key = ctx.env.SHOWCASE_CHECK_FORM_KEY;
  if (!key) return add('form', 'skipped', 'SHOWCASE_CHECK_FORM_KEY not set');
  const body = {
    name: 'Showcase check',
    email: 'showcase-check@loomwork.link',
    message: `Automated pnpm showcase:check submission (${new Date().toISOString()}). Safe to delete.`,
    page_url: `${ctx.siteBase}/contact`,
  };
  // Builder forms can require more than name, email and message: answer every required field
  const def = await ctx.call(`${api.base}/v2/forms/contact/`, { headers: authHeaders(key) }).catch(() => null);
  const extra = sampleAnswers(def?.json?.data?.definition?.fields ?? [], ['name', 'email', 'message']);
  if (Object.keys(extra).length) body.fields = extra;
  if (ctx.env.SHOWCASE_CHECK_TURNSTILE_TOKEN) body.turnstile_token = ctx.env.SHOWCASE_CHECK_TURNSTILE_TOKEN;
  const r = await ctx.call(`${api.base}/v2/forms/contact/submissions/`, jsonPost(key, body));
  if (r.status === 202) return add('form', 'ok', '202 received');
  if (r.status === 403 && r.json?.error?.code === 'TURNSTILE_FAILED') {
    return add('form', 'ok', 'key accepted; Turnstile rejected the unattended submission (expected with TURNSTILE_SECRET_KEY set)');
  }
  return add('form', 'fail', `POST /v2/forms/contact/submissions/ → ${errorText(r)}`);
}

async function checkoutCheck(api, ctx, add) {
  const key = ctx.env.SHOWCASE_CHECK_COMMERCE_KEY;
  if (!key) return add('checkout', 'skipped', 'SHOWCASE_CHECK_COMMERCE_KEY not set');
  const c = `${api.base}/v2/commerce`;

  let sku = ctx.env.SHOWCASE_CHECK_SKU;
  if (!sku) {
    const p = await ctx.call(`${c}/products/?page_size=50`, { headers: authHeaders(key) });
    if (p.status !== 200) return add('checkout', 'fail', `GET /v2/commerce/products/ → ${errorText(p)}`);
    for (const product of p.json?.data ?? []) {
      const v = (product.variants ?? []).find((x) => x.in_stock !== false && x.sku);
      if (v) {
        sku = v.sku;
        break;
      }
    }
    if (!sku) return add('checkout', 'fail', 'no in-stock product to buy (set SHOWCASE_CHECK_SKU)');
  }
  const lines = [{ sku, quantity: 1 }];

  const q = await ctx.call(`${c}/quote/`, jsonPost(key, { lines }));
  if (q.status !== 200) return add('checkout', 'fail', `POST /v2/commerce/quote/ → ${errorText(q)}`);
  const quote = q.json?.data ?? {};
  if (quote.test_mode !== true) return add('checkout', 'fail', 'the store is not in test mode (set COMMERCE_TEST_ONLY=true and test credentials)');
  if (quote.problems?.length) return add('checkout', 'fail', `quote problems: ${quote.problems.map((x) => x.code ?? x).join(', ')}`);
  const provider = ctx.env.SHOWCASE_CHECK_PROVIDER || quote.providers?.[0];
  if (!provider) {
    // Locally there are usually no test credentials (SHOWCASE_STRIPE_SECRET_KEY): not a failure there
    return add('checkout', ctx.local ? 'skipped' : 'fail', 'no payment provider is enabled');
  }

  const back = `${ctx.siteBase}/checkout/return?order={ORDER_ID}&token={TOKEN}`;
  const r = await ctx.call(`${c}/checkout/`, jsonPost(key, { provider, lines, success_url: back, cancel_url: `${ctx.siteBase}/cart` }));
  if (r.status !== 201) return add('checkout', 'fail', `POST /v2/commerce/checkout/ (${provider}) → ${errorText(r)}`);
  const d = r.json?.data ?? {};
  const session = d.redirect_url || d.paypal_order_id || d.amazon_pay;
  if (!session) return add('checkout', 'fail', `${provider} returned no provider URL or session`);

  if (d.order_id && d.token) {
    const s = await ctx.call(`${c}/orders/${encodeURIComponent(d.order_id)}/status/?token=${encodeURIComponent(d.token)}`, { headers: authHeaders(key) });
    if (s.status === 200 && s.json?.data?.test_mode !== true) return add('checkout', 'fail', `order ${d.order_id} is not a test-mode order`);
  }
  let where = '';
  if (typeof d.redirect_url === 'string') {
    try {
      where = ` → ${new URL(d.redirect_url).host}`;
    } catch {
      /* not a URL */
    }
  }
  return add('checkout', 'ok', `${provider} test session${where} (order ${d.order_id ?? '?'})`);
}

async function apexCheck(manifest, ctx, add) {
  const domain = manifest.domain;
  const www = manifest.hosts?.website ?? `www.${domain}`;
  const want = `https://${www}/x?showcase-check=1`;
  // Cloudflare's "Always Use HTTPS" may answer first (301 to https on the apex); allow that one extra hop.
  let url = `http://${domain}/x?showcase-check=1`;
  const hops = [];
  for (let i = 0; i < 3; i++) {
    const r = await ctx.get(url, { redirect: 'manual' });
    const loc = r.headers?.get?.('location') ?? '';
    hops.push(`${r.status}${loc ? ` → ${loc}` : ''}`);
    if (r.status !== 301 || !loc) break;
    const next = new URL(loc, url).href;
    if (next === want) return add('redirect', 'ok', `301 → ${want}`);
    if (new URL(next).host !== domain) break;
    url = next;
  }
  return add('redirect', 'fail', `expected 301 → ${want}, got ${hops.join(', ')}`);
}

/**
 * Run every check. Never throws for network errors: they become failed checks.
 * @returns {Promise<{ results: Array<{host:string, check:string, status:'ok'|'fail'|'skipped', detail:string}>, ok: boolean }>}
 */
export async function runChecks({ manifest, fetch: fetchFn, env = {}, local = false, skipOptional = false, timeoutMs = 15000 }) {
  const results = [];
  const targets = resolveTargets({ manifest, env, local, skipOptional });
  const firstDemo = targets.find((t) => t.kind === 'site' && t.demo);
  const ctx = {
    env,
    local,
    siteBase: firstDemo ? (local ? `https://${firstDemo.host}` : firstDemo.base) : `https://${manifest.hosts?.website ?? manifest.domain}`,
    get: (url, init = {}) => request(fetchFn, url, init, timeoutMs),
    call: (url, init) => request(fetchFn, url, init, timeoutMs),
  };

  const notRunning = new Set(local ? manifest.local?.not_running ?? [] : []);
  for (const t of targets) {
    const add = (check, status, detail = '') => results.push({ host: t.host, check, status, detail: redact(detail) });
    if (notRunning.has(t.service)) {
      add('health', 'skipped', 'not running locally (listed as skipped by pnpm showcase:local)');
      continue;
    }
    try {
      if (t.kind === 'api') {
        const h = await ctx.get(`${t.base}/health`);
        add('health', h.status === 200 && h.json?.status === 'ok' ? 'ok' : 'fail', h.status === 200 ? '/health' : `GET /health → ${h.status}`);
      } else if (t.kind === 'admin') {
        const h = await ctx.get(`${t.base}/login`);
        add('health', h.status === 200 ? 'ok' : 'fail', h.status === 200 ? '/login' : `GET /login → ${h.status}`);
        const email = manifest.visitor?.email;
        if (h.status === 200 && email) {
          if (h.text.includes(email)) add('banner', 'ok', 'visitor sign-in hint');
          else add('banner', 'skipped', 'no visitor sign-in hint on /login');
        }
      } else {
        await siteChecks(t, ctx, add);
      }
      add('tls', local ? 'skipped' : 'ok', local ? 'local' : 'https');
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e;
      add('tls', 'fail', local ? `connection failed: ${e.message}` : `TLS/DNS or connection failed: ${e.message}`);
      continue;
    }

    if (t.kind === 'api') {
      for (const fn of [formCheck, checkoutCheck]) {
        try {
          await fn(t, ctx, add);
        } catch (e) {
          if (!(e instanceof NetworkError)) throw e;
          add(fn === formCheck ? 'form' : 'checkout', 'fail', `request failed: ${e.message}`);
        }
      }
    }
  }

  if (manifest.domain && !String(env.SHOWCASE_ONLY ?? '').trim()) {
    const add = (check, status, detail = '') => results.push({ host: manifest.domain, check, status, detail: redact(detail) });
    if (local) add('redirect', 'skipped', 'local');
    else {
      try {
        await apexCheck(manifest, ctx, add);
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        add('redirect', 'fail', `request failed: ${e.message}`);
      }
    }
  }

  return { results, ok: results.every((r) => r.status !== 'fail') };
}

// --- output ------------------------------------------------------------------------------------------------

const CELL = { ok: 'ok', fail: 'FAIL', skipped: 'skip' };

/** A host × check grid ("-" where a check does not apply), then the details of every failed or skipped check. */
export function formatTable(results) {
  const hosts = [...new Set(results.map((r) => r.host))];
  const cols = CHECKS.filter((c) => results.some((r) => r.check === c));
  const extra = [...new Set(results.map((r) => r.check))].filter((c) => !CHECKS.includes(c));
  const columns = [...cols, ...extra];
  const cell = (h, c) => CELL[results.find((r) => r.host === h && r.check === c)?.status] ?? '-';
  const rows = [['host', ...columns], ...hosts.map((h) => [h, ...columns.map((c) => cell(h, c))])];
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const lines = rows.map((r) => r.map((v, i) => v.padEnd(widths[i])).join('  ').trimEnd());

  const notes = results.filter((r) => r.status !== 'ok' && r.detail);
  if (notes.length) {
    lines.push('');
    for (const r of notes) lines.push(`${CELL[r.status]}  ${r.host} ${r.check}: ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === 'fail').length;
  lines.push('');
  lines.push(failed ? `${failed} check(s) failed.` : 'All checks passed.');
  return redact(lines.join('\n'));
}

// --- CLI -----------------------------------------------------------------------------------------------------

const USAGE = `Usage: pnpm showcase:check [--local] [--skip-optional] [--json]

  --local          check the local showcase stack (pnpm showcase:local) on http://localhost
  --skip-optional  leave out optional demo tenants
  --json           print JSON results

Environment: SHOWCASE_ONLY, SHOWCASE_CHECK_FORM_KEY, SHOWCASE_CHECK_TURNSTILE_TOKEN,
SHOWCASE_CHECK_COMMERCE_KEY, SHOWCASE_CHECK_SKU, SHOWCASE_CHECK_PROVIDER.
With --local, missing values are read from .showcase/local.env.`;

export async function main(argv = process.argv.slice(2), io = {}) {
  const out = io.stdout ?? process.stdout;
  const err = io.stderr ?? process.stderr;
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    err.write(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (args.help) {
    out.write(`${USAGE}\n`);
    return 0;
  }
  // pnpm showcase:local writes .showcase/showcase.local.json when site ports were moved (SHOWCASE_LOCAL_PORTS)
  const localManifest = resolve(ROOT, '.showcase/showcase.local.json');
  const manifestFile = process.env.SHOWCASE_MANIFEST || (args.local && existsSync(localManifest) ? localManifest : resolve(HERE, 'showcase.json'));
  const manifest = io.manifest ?? JSON.parse(readFileSync(manifestFile, 'utf8'));
  let env = { ...(io.env ?? process.env) };
  if (args.local) {
    const file = resolve(ROOT, '.showcase/local.env');
    if (existsSync(file)) env = { ...parseEnvFile(readFileSync(file, 'utf8')), ...env };
  }
  const { results, ok } = await runChecks({ manifest, fetch: io.fetch ?? globalThis.fetch, env, local: args.local, skipOptional: args.skipOptional });
  if (args.json) out.write(`${redact(JSON.stringify({ ok, local: args.local, results }, null, 2))}\n`);
  else out.write(`${formatTable(results)}\n`);
  return ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`${redact(e?.stack ?? e)}\n`);
      process.exit(1);
    }
  );
}
