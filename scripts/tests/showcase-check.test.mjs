import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  formatTable,
  parseArgs,
  parseEnvFile,
  redact,
  resolveTargets,
  runChecks,
} from '../showcase/check.mjs';

const realManifest = JSON.parse(readFileSync(new URL('../showcase/showcase.json', import.meta.url), 'utf8'));

/** A small manifest: the website, one demo per kind of health route, one optional demo. */
const manifest = {
  domain: 'loomwork.link',
  hosts: { website: 'www.loomwork.link', api: 'api.loomwork.link', admin: 'cms.loomwork.link', media: 'media.loomwork.link' },
  visitor: { email: 'demo@loomwork.link' },
  tenants: [
    { slug: 'loomwork', host: 'www.loomwork.link', service: 'website', starter: 'website', site_id: 'www', local_port: 4500, demo: false, optional: true },
    { slug: 'ember-and-oak', host: 'coffee.loomwork.link', service: 'site-coffee', starter: 'nextjs', site_id: 'coffee', local_port: 4501, demo: true },
    { slug: 'northlight-studio', host: 'agency.loomwork.link', service: 'site-agency', starter: 'aspnetcore', site_id: 'agency', local_port: 4505, demo: true },
    { slug: 'volta', host: 'launch.loomwork.link', service: 'site-launch', starter: 'astro', site_id: 'launch', local_port: 4507, demo: true, optional: true },
  ],
  local: { api_port: 3970, admin_port: 3971 },
};

const READ_KEY = 'cms_read_0123456789abcdef0123456789abcdef';
const WRITE_KEY = 'cms_write_fedcba9876543210fedcba9876543210';

const BANNER_HTML = '<html><body><aside class="demo-bar" role="note"><p><strong>DEMO</strong> · Ember &amp; Oak is a fictional business.</p></aside></body></html>';
const SITEMAP = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>x</loc></url></urlset>';

function res(status, body = '', headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => h.get(k.toLowerCase()) ?? null },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

/**
 * A fake network: routes keyed "METHOD url" (url without query) → response or function(init, url) → response.
 * Records every call. Unknown URLs throw like a DNS failure would.
 */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, init });
    const u = new URL(url);
    const key = `${method} ${u.origin}${u.pathname}`;
    const r = routes[key];
    if (r === undefined) throw new TypeError(`fetch failed: getaddrinfo ENOTFOUND ${u.hostname}`);
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r(init, u) : r;
  };
  fn.calls = calls;
  return fn;
}

function healthyRoutes(base = 'https', hosts = {}) {
  const h = { api: 'api.loomwork.link', admin: 'cms.loomwork.link', www: 'www.loomwork.link', coffee: 'coffee.loomwork.link', agency: 'agency.loomwork.link', launch: 'launch.loomwork.link', ...hosts };
  const o = (k) => `${base}://${h[k]}`;
  const routes = {
    [`GET ${o('api')}/health`]: res(200, { status: 'ok', timestamp: '2026-12-17T00:00:00Z' }),
    [`GET ${o('admin')}/login`]: res(200, '<html><form>Sign in</form><p>Try it: demo@loomwork.link</p></html>'),
    'GET http://loomwork.link/x': res(301, '', { location: 'https://www.loomwork.link/x?showcase-check=1' }),
  };
  for (const site of ['www', 'coffee', 'agency', 'launch']) {
    routes[`GET ${o(site)}/robots.txt`] = res(200, `User-agent: *\nAllow: /\nSitemap: https://${site}.loomwork.link/sitemap.xml\n`);
    routes[`GET ${o(site)}/sitemap.xml`] = res(200, SITEMAP);
    routes[`GET ${o(site)}/`] = res(200, site === 'www' ? '<html>Loomwork</html>' : BANNER_HTML);
  }
  routes[`GET ${o('agency')}/healthz`] = res(200, 'ok');
  return routes;
}

const statusOf = (results, host, check) => results.find((r) => r.host === host && r.check === check)?.status;

// --- arguments, env files, redaction ---------------------------------------------------------------

test('parseArgs reads the flags', () => {
  assert.deepEqual(parseArgs([]), { json: false, local: false, skipOptional: false, help: false });
  assert.deepEqual(parseArgs(['--json', '--local', '--skip-optional']), { json: true, local: true, skipOptional: true, help: false });
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
});

test('parseEnvFile reads KEY=value lines, ignores comments and strips quotes', () => {
  const env = parseEnvFile(`# local keys\nSHOWCASE_CHECK_FORM_KEY=${READ_KEY}\n\nexport SHOWCASE_CHECK_SKU="EO-BEANS-250"\nBAD LINE\nX='y z'\n`);
  assert.deepEqual(env, { SHOWCASE_CHECK_FORM_KEY: READ_KEY, SHOWCASE_CHECK_SKU: 'EO-BEANS-250', X: 'y z' });
});

test('redact hides read and write keys anywhere in a string', () => {
  assert.equal(redact(`key ${READ_KEY} and ${WRITE_KEY}.`), 'key cms_read_[redacted] and cms_write_[redacted].');
  assert.equal(redact('nothing here'), 'nothing here');
});

// --- targets ------------------------------------------------------------------------------------------

test('resolveTargets lists the API, the Admin UI, the website and every site over https', () => {
  const targets = resolveTargets({ manifest, env: {} });
  assert.deepEqual(
    targets.map((t) => [t.host, t.kind, t.base]),
    [
      ['api.loomwork.link', 'api', 'https://api.loomwork.link'],
      ['cms.loomwork.link', 'admin', 'https://cms.loomwork.link'],
      ['www.loomwork.link', 'website', 'https://www.loomwork.link'],
      ['coffee.loomwork.link', 'site', 'https://coffee.loomwork.link'],
      ['agency.loomwork.link', 'site', 'https://agency.loomwork.link'],
      ['launch.loomwork.link', 'site', 'https://launch.loomwork.link'],
    ]
  );
});

test('--skip-optional drops optional demo tenants but keeps the website', () => {
  const hosts = resolveTargets({ manifest, env: {}, skipOptional: true }).map((t) => t.host);
  assert.ok(hosts.includes('www.loomwork.link'));
  assert.ok(!hosts.includes('launch.loomwork.link'));
});

test('SHOWCASE_ONLY limits the hosts (host names or Railway service names)', () => {
  const hosts = resolveTargets({ manifest, env: { SHOWCASE_ONLY: 'api.loomwork.link, site-coffee' } }).map((t) => t.host);
  assert.deepEqual(hosts, ['api.loomwork.link', 'coffee.loomwork.link']);
});

test('local mode targets localhost ports from the manifest', () => {
  const targets = resolveTargets({ manifest, env: {}, local: true });
  assert.deepEqual(
    targets.map((t) => [t.host, t.base]),
    [
      ['api.loomwork.link', 'http://localhost:3970'],
      ['cms.loomwork.link', 'http://localhost:3971'],
      ['www.loomwork.link', 'http://localhost:4500'],
      ['coffee.loomwork.link', 'http://localhost:4501'],
      ['agency.loomwork.link', 'http://localhost:4505'],
      ['launch.loomwork.link', 'http://localhost:4507'],
    ]
  );
});

test('local mode falls back to the fixed port map when the manifest has no local ports', () => {
  const bare = {
    ...manifest,
    local: undefined,
    tenants: manifest.tenants.map(({ local_port, ...t }) => t),
  };
  const bases = Object.fromEntries(resolveTargets({ manifest: bare, env: {}, local: true }).map((t) => [t.host, t.base]));
  assert.equal(bases['api.loomwork.link'], 'http://localhost:3970');
  assert.equal(bases['cms.loomwork.link'], 'http://localhost:3971');
  assert.equal(bases['www.loomwork.link'], 'http://localhost:4500');
  assert.equal(bases['agency.loomwork.link'], 'http://localhost:4505');
  assert.equal(bases['launch.loomwork.link'], 'http://localhost:4507');
});

test('the real manifest resolves every host, with a distinct local port each', () => {
  const remote = resolveTargets({ manifest: realManifest, env: {} });
  const local = resolveTargets({ manifest: realManifest, env: {}, local: true });
  assert.ok(remote.length >= 9, 'api, admin, www and the demos');
  assert.ok(remote.every((t) => t.base.startsWith('https://') && t.base.endsWith('.loomwork.link')));
  const ports = local.map((t) => new URL(t.base).port);
  assert.equal(new Set(ports).size, ports.length);
});

// --- checks ---------------------------------------------------------------------------------------------

test('a healthy showcase passes every check; keyed checks are skipped without keys', async () => {
  const fetch = fakeFetch(healthyRoutes());
  const { results, ok } = await runChecks({ manifest, fetch, env: {} });
  assert.equal(ok, true, formatTable(results));
  assert.ok(results.every((r) => r.status !== 'fail'));
  assert.equal(statusOf(results, 'api.loomwork.link', 'health'), 'ok');
  assert.equal(statusOf(results, 'api.loomwork.link', 'tls'), 'ok');
  assert.equal(statusOf(results, 'cms.loomwork.link', 'health'), 'ok');
  assert.equal(statusOf(results, 'cms.loomwork.link', 'banner'), 'ok');
  assert.equal(statusOf(results, 'coffee.loomwork.link', 'banner'), 'ok');
  assert.equal(statusOf(results, 'coffee.loomwork.link', 'robots'), 'ok');
  assert.equal(statusOf(results, 'coffee.loomwork.link', 'sitemap'), 'ok');
  assert.equal(statusOf(results, 'agency.loomwork.link', 'health'), 'ok');
  assert.equal(statusOf(results, 'loomwork.link', 'redirect'), 'ok');
  assert.equal(statusOf(results, 'api.loomwork.link', 'form'), 'skipped');
  assert.equal(statusOf(results, 'api.loomwork.link', 'checkout'), 'skipped');
  assert.equal(statusOf(results, 'www.loomwork.link', 'banner'), undefined, 'the website is not a demo');
});

test('the ASP.NET Core site is health-checked at /healthz, the others at /robots.txt', async () => {
  const fetch = fakeFetch(healthyRoutes());
  await runChecks({ manifest, fetch, env: {} });
  assert.ok(fetch.calls.some((c) => c.url === 'https://agency.loomwork.link/healthz'));
  assert.ok(!fetch.calls.some((c) => c.url === 'https://coffee.loomwork.link/healthz'));
});

test('a failed https request is reported as a TLS/DNS failure and fails the run', async () => {
  const routes = healthyRoutes();
  for (const k of Object.keys(routes)) if (k.includes('coffee.')) delete routes[k];
  const { results, ok } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(ok, false);
  const tls = results.find((r) => r.host === 'coffee.loomwork.link' && r.check === 'tls');
  assert.equal(tls.status, 'fail');
  assert.match(tls.detail, /TLS\/DNS/);
});

test('a demo site without the demo banner fails', async () => {
  const routes = healthyRoutes();
  routes['GET https://coffee.loomwork.link/'] = res(200, '<html><body>no banner</body></html>');
  const { results, ok } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(ok, false);
  assert.equal(statusOf(results, 'coffee.loomwork.link', 'banner'), 'fail');
});

test('the sitemap is found from robots.txt and must be a urlset or sitemapindex', async () => {
  const routes = healthyRoutes();
  routes['GET https://www.loomwork.link/robots.txt'] = res(200, 'User-agent: *\nSitemap: https://www.loomwork.link/sitemap-index.xml\n');
  routes['GET https://www.loomwork.link/sitemap-index.xml'] = res(200, '<?xml version="1.0"?><sitemapindex></sitemapindex>');
  routes['GET https://coffee.loomwork.link/sitemap.xml'] = res(200, '<html>not a sitemap</html>');
  const { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(statusOf(results, 'www.loomwork.link', 'sitemap'), 'ok');
  assert.equal(statusOf(results, 'coffee.loomwork.link', 'sitemap'), 'fail');
});

test('the apex redirect must be a 301 to www keeping the path and query', async () => {
  const routes = healthyRoutes();
  routes['GET http://loomwork.link/x'] = res(302, '', { location: 'https://www.loomwork.link/' });
  const { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  const r = results.find((x) => x.host === 'loomwork.link');
  assert.equal(r.status, 'fail');
  assert.match(r.detail, /302/);
});

test('the apex redirect may first go to https on the apex (Always Use HTTPS), then to www', async () => {
  const routes = healthyRoutes();
  routes['GET http://loomwork.link/x'] = res(301, '', { location: 'https://loomwork.link/x?showcase-check=1' });
  routes['GET https://loomwork.link/x'] = res(301, '', { location: 'https://www.loomwork.link/x?showcase-check=1' });
  const { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(statusOf(results, 'loomwork.link', 'redirect'), 'ok');
});

test('an apex redirect that drops the path fails', async () => {
  const routes = healthyRoutes();
  routes['GET http://loomwork.link/x'] = res(301, '', { location: 'https://www.loomwork.link/' });
  const { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(statusOf(results, 'loomwork.link', 'redirect'), 'fail');
});

test('a missing visitor hint on the sign-in page is skipped, not failed', async () => {
  const routes = healthyRoutes();
  routes['GET https://cms.loomwork.link/login'] = res(200, '<html><form>Sign in</form></html>');
  const { results, ok } = await runChecks({ manifest, fetch: fakeFetch(routes), env: {} });
  assert.equal(ok, true);
  assert.equal(statusOf(results, 'cms.loomwork.link', 'banner'), 'skipped');
});

test('the contact form check posts the plain contact body with the key in a header', async () => {
  const routes = healthyRoutes();
  let seen;
  routes['POST https://api.loomwork.link/v2/forms/contact/submissions/'] = (init, u) => {
    seen = { init, u };
    return res(202, { data: { received: true } });
  };
  const { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: { SHOWCASE_CHECK_FORM_KEY: READ_KEY } });
  assert.equal(statusOf(results, 'api.loomwork.link', 'form'), 'ok');
  assert.equal(seen.init.headers.authorization, `Bearer ${READ_KEY}`);
  assert.equal(seen.u.search, '', 'the key is never in the URL');
  const body = JSON.parse(seen.init.body);
  assert.equal(typeof body.email, 'string');
  assert.ok(body.message.length > 0);
});

test('the form check reports Turnstile enforcement as ok, and other errors as failures', async () => {
  const routes = healthyRoutes();
  routes['POST https://api.loomwork.link/v2/forms/contact/submissions/'] = res(403, { error: { code: 'TURNSTILE_FAILED', message: 'no' } });
  let { results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: { SHOWCASE_CHECK_FORM_KEY: READ_KEY } });
  assert.equal(statusOf(results, 'api.loomwork.link', 'form'), 'ok');
  assert.match(results.find((r) => r.check === 'form').detail, /Turnstile/);

  routes['POST https://api.loomwork.link/v2/forms/contact/submissions/'] = res(401, { error: { code: 'UNAUTHORIZED', message: `bad key ${READ_KEY}` } });
  ({ results } = await runChecks({ manifest, fetch: fakeFetch(routes), env: { SHOWCASE_CHECK_FORM_KEY: READ_KEY } }));
  const form = results.find((r) => r.check === 'form');
  assert.equal(form.status, 'fail');
  assert.ok(!form.detail.includes(READ_KEY), 'keys are redacted from details');
});

function commerceRoutes({ testMode = true, providers = ['stripe'], checkout } = {}) {
  const routes = healthyRoutes();
  const api = 'https://api.loomwork.link/v2/commerce';
  routes[`GET ${api}/products/`] = res(200, {
    data: [
      { slug: 'gone', variants: [{ sku: 'SOLD-OUT', in_stock: false }] },
      { slug: 'beans', variants: [{ sku: 'EO-BEANS-250', in_stock: true }] },
    ],
    meta: { count: 2 },
  });
  routes[`POST ${api}/quote/`] = res(200, { data: { currency: 'USD', subtotal: 1800, lines: [{ sku: 'EO-BEANS-250' }], problems: [], providers, test_mode: testMode } });
  routes[`POST ${api}/checkout/`] =
    checkout ?? ((init) => res(201, { data: { order_id: 'ord_1', token: 'tok_1', provider: JSON.parse(init.body).provider, redirect_url: 'https://checkout.stripe.com/c/pay/cs_test_1' } }));
  routes[`GET ${api}/orders/ord_1/status/`] = res(200, { data: { status: 'pending', test_mode: testMode } });
  return routes;
}

test('the checkout check picks an in-stock sku, needs test mode and a provider URL', async () => {
  const fetch = fakeFetch(commerceRoutes());
  const { results, ok } = await runChecks({ manifest, fetch, env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY } });
  assert.equal(ok, true, formatTable(results));
  const c = results.find((r) => r.check === 'checkout');
  assert.equal(c.status, 'ok');
  assert.match(c.detail, /stripe/);
  const post = fetch.calls.find((x) => x.url.endsWith('/v2/commerce/checkout/'));
  const body = JSON.parse(post.init.body);
  assert.deepEqual(body.lines, [{ sku: 'EO-BEANS-250', quantity: 1 }]);
  assert.equal(body.provider, 'stripe');
  assert.ok(fetch.calls.every((x) => !x.url.includes(READ_KEY)), 'the key stays out of URLs');
});

test('the checkout check fails when the store is not in test mode', async () => {
  const { results, ok } = await runChecks({ manifest, fetch: fakeFetch(commerceRoutes({ testMode: false })), env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY } });
  assert.equal(ok, false);
  assert.match(results.find((r) => r.check === 'checkout').detail, /test mode/i);
});

test('the checkout check fails when no provider is enabled or no provider URL comes back', async () => {
  let { results } = await runChecks({ manifest, fetch: fakeFetch(commerceRoutes({ providers: [] })), env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY } });
  assert.equal(statusOf(results, 'api.loomwork.link', 'checkout'), 'fail');

  const noUrl = () => res(201, { data: { order_id: 'ord_1', token: 'tok_1', provider: 'stripe', redirect_url: null } });
  ({ results } = await runChecks({ manifest, fetch: fakeFetch(commerceRoutes({ checkout: noUrl })), env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY } }));
  assert.equal(statusOf(results, 'api.loomwork.link', 'checkout'), 'fail');
});

test('PayPal counts as a provider session when it returns its order id', async () => {
  const paypal = (init) => res(201, { data: { order_id: 'ord_1', token: 'tok_1', provider: 'paypal', redirect_url: null, paypal_order_id: 'PP-1', client_id: 'c' } });
  const { results } = await runChecks({
    manifest,
    fetch: fakeFetch(commerceRoutes({ providers: ['paypal'], checkout: paypal })),
    env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY },
  });
  assert.equal(statusOf(results, 'api.loomwork.link', 'checkout'), 'ok');
});

test('SHOWCASE_CHECK_SKU and SHOWCASE_CHECK_PROVIDER override the defaults', async () => {
  const fetch = fakeFetch(commerceRoutes({ providers: ['stripe', 'paypal'] }));
  await runChecks({ manifest, fetch, env: { SHOWCASE_CHECK_COMMERCE_KEY: READ_KEY, SHOWCASE_CHECK_SKU: 'MY-SKU', SHOWCASE_CHECK_PROVIDER: 'stripe' } });
  assert.ok(!fetch.calls.some((x) => x.url.includes('/v2/commerce/products/')));
  const body = JSON.parse(fetch.calls.find((x) => x.url.endsWith('/checkout/')).init.body);
  assert.deepEqual(body.lines, [{ sku: 'MY-SKU', quantity: 1 }]);
});

// --- local mode ----------------------------------------------------------------------------------------

test('local mode checks localhost, skips TLS and the apex redirect', async () => {
  const routes = healthyRoutes('http', {
    api: 'localhost:3970',
    admin: 'localhost:3971',
    www: 'localhost:4500',
    coffee: 'localhost:4501',
    agency: 'localhost:4505',
    launch: 'localhost:4507',
  });
  // robots.txt in local mode still names the public sitemap URL: the check reads it on the local origin
  routes['GET http://localhost:4501/robots.txt'] = res(200, 'User-agent: *\nSitemap: https://coffee.loomwork.link/sitemap.xml\n');
  const fetch = fakeFetch(routes);
  const { results, ok } = await runChecks({ manifest, fetch, env: {}, local: true });
  assert.equal(ok, true, formatTable(results));
  assert.ok(fetch.calls.every((c) => c.url.startsWith('http://localhost:')), 'no public host is contacted');
  const tls = results.filter((r) => r.check === 'tls');
  assert.ok(tls.length > 0 && tls.every((r) => r.status === 'skipped' && r.detail === 'local'));
  const redirect = results.find((r) => r.check === 'redirect');
  assert.equal(redirect.status, 'skipped');
  assert.equal(redirect.detail, 'local');
});

// --- output ------------------------------------------------------------------------------------------------

test('formatTable shows a host × check grid, details for failures and never a key', () => {
  const results = [
    { host: 'api.loomwork.link', check: 'health', status: 'ok', detail: '' },
    { host: 'api.loomwork.link', check: 'form', status: 'fail', detail: `401 for ${READ_KEY}` },
    { host: 'coffee.loomwork.link', check: 'banner', status: 'skipped', detail: 'local' },
  ];
  const out = formatTable(results);
  const lines = out.split('\n');
  assert.match(lines[0], /host\s+health\s+banner\s+form/);
  assert.match(out, /api\.loomwork\.link\s+ok\s+-\s+FAIL/);
  assert.match(out, /coffee\.loomwork\.link\s+-\s+skip\s+-/);
  assert.match(out, /cms_read_\[redacted\]/);
  assert.ok(!out.includes(READ_KEY));
});

test('answers a builder form\'s required fields, and skips hosts showcase:local did not start', async () => {
  const { sampleAnswers, runChecks } = await import('../showcase/check.mjs');
  assert.deepEqual(
    sampleAnswers([
      { key: 'name', type: 'short_text', required: true },
      { key: 'topic', type: 'dropdown', required: true, options: [{ value: 'order', label: 'An order' }] },
      { key: 'guests', type: 'number', required: true, validation: { min: 2 } },
      { key: 'notes', type: 'long_text' },
      { key: 'hello', type: 'statement', required: true },
    ], ['name']),
    { topic: 'order', guests: 2 }
  );
  const m = { domain: 'x.test', hosts: { api: 'api.x.test', admin: 'cms.x.test', website: 'www.x.test' }, local: { api_port: 1, admin_port: 2, not_running: ['website', 'api', 'admin'] }, tenants: [{ slug: 'w', host: 'www.x.test', service: 'website', starter: 'website', site_id: 'www', local_port: 3 }] };
  const { results } = await runChecks({ manifest: m, fetch: async () => { throw new Error('no network'); }, local: true });
  assert.ok(results.every((r) => r.status === 'skipped'));
});
