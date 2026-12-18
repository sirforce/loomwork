/** Spec 057: commerce against a real database, with every payment provider mocked. */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { Writable } from 'node:stream';
import { generateKeyPairSync } from 'node:crypto';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { signStripePayload } from '../../src/modules/commerce/providers/stripe.js';
import { signShopifyPayload } from '../../src/modules/commerce/providers/shopify.js';
import { signSnsMessage } from '../../src/modules/commerce/providers/amazon-pay.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { createOrganization, memoryStorage } from './fixtures.js';
import { setWebhookCheckFetch } from '../../src/modules/commerce/webhook-check.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';

const EMBER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples/dist/ember-and-oak.loomwork.json');

// Capture everything the API logs, to prove secrets never reach the logs
let logged = '';
const logStream = new Writable({ write(chunk, _enc, cb) { logged += chunk.toString(); cb(); } });
const app = await buildApp({ logger: { level: 'trace', stream: logStream } as never });
await app.ready();
afterAll(() => app.close());

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

const STRIPE_KEY = 'sk_test_51SecretValueForTests0001';
const STRIPE_WHSEC = 'whsec_SecretSigningValue0001';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

type Reply = { status?: number; body: unknown };
let replies: Array<{ match: RegExp; reply: Reply | ((url: string, init?: RequestInit) => Reply) }>;
let calls: Array<{ url: string; init?: RequestInit }>;

function onFetch(match: RegExp, reply: Reply | ((url: string, init?: RequestInit) => Reply)) {
  replies.push({ match, reply });
}

describe('Commerce (database)', () => {
  let orgId: string;
  let read: string;
  let write: string;

  beforeEach(async () => {
    resetVisitorLimits();
    vi.stubEnv('COMMERCE_TEST_ONLY', '');
    add.mockClear();
    logged = '';
    replies = [];
    calls = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), ...(init && { init }) });
      const r = replies.find((x) => x.match.test(String(url)));
      if (!r) throw new Error(`unexpected fetch ${url}`);
      const reply = typeof r.reply === 'function' ? r.reply(String(url), init) : r.reply;
      return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status ?? 200 });
    });
    orgId = (await createOrganization('shop')).id;
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    await prisma.webhook.create({ data: { organizationId: orgId, name: 'Orders', url: 'https://hooks.example/orders', events: ['ORDER_ALL'], isActive: true } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const adminReq = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: unknown) =>
    app.inject({ method, url: `/v2/admin/commerce/${path}`, headers: { authorization: `Bearer ${write}`, 'x-loomwork-actor': 'sam@example.com' }, ...(payload !== undefined && { payload: payload as object }) });
  const pub = (method: 'GET' | 'POST', path: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url: `/v2/commerce/${path}`, headers: { authorization: `Bearer ${read}`, ...headers }, ...(payload !== undefined && { payload: payload as object }) });
  const webhookEvents = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);

  let counter = 0;
  async function addItem(collectionKey: string, fields: Record<string, unknown>, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
    const collection = await prisma.collection.findUniqueOrThrow({ where: { key_organizationId: { key: collectionKey, organizationId: orgId } } });
    counter += 1;
    return prisma.collectionItem.create({
      data: {
        organizationId: orgId,
        collectionId: collection.id,
        numericId: counter,
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT', isDraft: status !== 'PUBLISHED', fields: fields as object }] },
      },
    });
  }

  async function seedCatalog() {
    const res = await adminReq('POST', 'catalog/install/', {});
    expect(res.statusCode).toBe(200);
    const cat = await addItem('product-categories', { title: 'Single origin', slug: 'single-origin' });
    const guji = await addItem('products', {
      title: 'Ethiopia Guji', slug: 'ethiopia-guji', summary: 'Peach and jasmine.', description: '<p>Washed.</p>', images: ['https://media.test/guji.png'], category: cat.numericId, status: 'active',
      variants: [
        { sku: 'EO-GUJI-340-WB', title: '340 g / Whole bean', options: [{ name: 'size', value: '340 g' }, { name: 'grind', value: 'Whole bean' }], price: 1800, currency: 'USD', stock: 5, shopify_variant_id: '111' },
        { sku: 'EO-GUJI-1KG-WB', options: [{ name: 'size', value: '1 kg' }, { name: 'grind', value: 'Whole bean' }], price: 5200, currency: 'USD', stock: 0 },
        { sku: 'EO-GUJI-340-GR', options: [{ name: 'size', value: '340 g' }, { name: 'grind', value: 'Ground' }], price: 1800, currency: 'USD', stock: null },
      ],
    });
    await addItem('products', { title: 'Kettle', slug: 'kettle', images: ['https://media.test/kettle.png'], related: [guji.numericId], variants: [{ sku: 'GEAR-KETTLE', price: 6500, currency: 'USD' }] });
    await addItem('products', { title: 'Retired', slug: 'retired', status: 'archived', variants: [{ sku: 'OLD-1', price: 100, currency: 'USD' }] });
    await addItem('products', { title: 'Draft', slug: 'draft', variants: [{ sku: 'DRAFT-1', price: 100, currency: 'USD' }] }, 'DRAFT');
  }

  async function enable(provider: string, credentials: Record<string, string>, mode = 'test') {
    const res = await adminReq('PATCH', `providers/${provider}/`, { enabled: true, mode, credentials });
    expect(res.statusCode, res.body).toBe(200);
    return res;
  }

  const cart = { lines: [{ sku: 'EO-GUJI-340-WB', quantity: 2 }] };
  const checkoutBody = (provider: string) => ({ provider, ...cart, success_url: 'https://shop.test/thanks/{ORDER_ID}?token={TOKEN}', cancel_url: 'https://shop.test/cart', email: 'ada@example.com' });

  // --- Catalog -------------------------------------------------------------------------------------

  it('installs the catalog template idempotently and reports it in settings', async () => {
    let s = await adminReq('GET', 'settings/');
    expect(s.json().data.catalog).toEqual({ installed: false, missing: ['product-categories', 'products'] });
    const first = await adminReq('POST', 'catalog/install/', {});
    expect(first.json().data).toMatchObject({ created: ['product-categories', 'products'], updated: [], installed: true, missing: [] });
    const again = await adminReq('POST', 'catalog/install/', {});
    expect(again.json().data).toMatchObject({ created: [], updated: [], installed: true });
    s = await adminReq('GET', 'settings/');
    expect(s.json().data.catalog).toEqual({ installed: true, missing: [] });
    const products = await prisma.collection.findUniqueOrThrow({ where: { key_organizationId: { key: 'products', organizationId: orgId } } });
    const variants = (products.schema as { fields: Array<{ key: string; fields?: Array<{ key: string; format?: string }> }> }).fields.find((f) => f.key === 'variants')!;
    expect(variants.fields!.find((f) => f.key === 'price')!.format).toBe('money');
  });

  it('lists published active products with variants, availability and price ranges; detail has related and SEO', async () => {
    await seedCatalog();
    const res = await pub('GET', 'products/');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.meta).toEqual({ count: 2, previous_page: null, next_page: null });
    expect(body.data.map((p: { slug: string }) => p.slug)).toEqual(['ethiopia-guji', 'kettle']);
    expect(body.data[0]).toMatchObject({
      slug: 'ethiopia-guji', title: 'Ethiopia Guji', summary: 'Peach and jasmine.', images: [{ url: 'https://media.test/guji.png', alt: 'Ethiopia Guji' }],
      category: { slug: 'single-origin', title: 'Single origin' }, price_range: { min: 1800, max: 5200, currency: 'USD' },
    });
    expect(body.data[0].variants[0]).toEqual({ sku: 'EO-GUJI-340-WB', title: '340 g / Whole bean', options: { size: '340 g', grind: 'Whole bean' }, price: 1800, compare_at_price: null, currency: 'USD', in_stock: true, stock: 5, image: null });
    expect(body.data[0].variants[1]).toMatchObject({ in_stock: false, stock: 0 });
    expect(JSON.stringify(body)).not.toContain('shopify_variant_id');
    expect((await pub('GET', 'products/?category=single-origin')).json().meta.count).toBe(1);

    const detail = await pub('GET', 'products/kettle/');
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data).toMatchObject({ slug: 'kettle', description: null, related: [{ slug: 'ethiopia-guji', title: 'Ethiopia Guji', price_range: { min: 1800 } }] });
    expect(detail.json().data.seo).toBeTruthy();
    expect((await pub('GET', 'products/retired/')).statusCode).toBe(404);
    expect((await pub('GET', 'products/draft/')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/v2/commerce/products/' })).statusCode).toBe(401);
  });

  it('quotes from the published catalog, never client prices', async () => {
    await seedCatalog();
    await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    const res = await pub('POST', 'quote/', { lines: [{ sku: 'EO-GUJI-340-WB', quantity: 2, price: 1 }, { sku: 'OLD-1', quantity: 1 }, { sku: 'DRAFT-1', quantity: 1 }, { sku: 'EO-GUJI-1KG-WB', quantity: 1 }] });
    expect(res.statusCode).toBe(200);
    const q = res.json().data;
    expect(q).toMatchObject({ currency: 'USD', subtotal: 3600 + 5200, providers: ['stripe'], test_mode: true });
    expect(q.lines[0]).toEqual({ sku: 'EO-GUJI-340-WB', quantity: 2, unit_price: 1800, total: 3600, title: 'Ethiopia Guji', variant_title: '340 g / Whole bean', image: 'https://media.test/guji.png', product_slug: 'ethiopia-guji' });
    expect(q.problems.map((p: { sku: string; code: string }) => `${p.sku}:${p.code}`)).toEqual(['OLD-1:ARCHIVED', 'DRAFT-1:UNKNOWN_SKU', 'EO-GUJI-1KG-WB:OUT_OF_STOCK']);
    expect((await pub('POST', 'quote/', { lines: 'nope' })).statusCode).toBe(422);
  });

  // --- Settings and credentials --------------------------------------------------------------------

  it('keeps credentials write-only: sealed at rest, never returned, logged or audited by value', async () => {
    const res = await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    const view = res.json().data;
    expect(view).toMatchObject({ provider: 'stripe', enabled: true, mode: 'test', credentials: { secret_key: { set: true, last4: '0001' }, webhook_secret: { set: true, last4: '0001' } } });
    expect(view.webhook_url).toMatch(new RegExp(`/v2/commerce/webhooks/stripe/${orgId}$`));
    const settings = await adminReq('GET', 'settings/');
    const all = JSON.stringify(settings.json());
    expect(settings.json().data.providers.map((p: { provider: string }) => p.provider)).toEqual(['stripe', 'paypal', 'shopify', 'amazon_pay']);
    for (const secret of [STRIPE_KEY, STRIPE_WHSEC, 'SecretValue']) {
      expect(all).not.toContain(secret);
      expect(JSON.stringify(res.json())).not.toContain(secret);
      expect(logged).not.toContain(secret);
    }
    const row = await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: orgId, provider: 'stripe' } });
    expect(JSON.stringify(row)).not.toContain(STRIPE_KEY);
    await getAuditWriter().flush();
    const audit = await prisma.auditEvent.findMany({ where: { organizationId: orgId } });
    expect(audit.some((a) => a.action === 'commerce.provider.updated')).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('SecretValue');

    // null clears a field (and the provider can't stay enabled without it)
    expect((await adminReq('PATCH', 'providers/stripe/', { credentials: { webhook_secret: null } })).statusCode).toBe(422);
    const off = await adminReq('PATCH', 'providers/stripe/', { enabled: false, credentials: { webhook_secret: null } });
    expect(off.json().data.credentials.webhook_secret).toEqual({ set: false, last4: null, required: true });
  });

  describe('the provider has to know this environment\'s webhook address (spec 064 §7.3)', () => {
    const endpoints = (list: Array<{ url: string; status?: string; enabled_events?: string[] }>) =>
      setWebhookCheckFetch(vi.fn(async () => new Response(JSON.stringify({ data: list.map((e) => ({ status: 'enabled', enabled_events: ['*'], ...e })) }), { status: 200 })) as never);
    const mine = () => `http://localhost:80/v2/commerce/webhooks/stripe/${orgId}`;
    const keys = { credentials: { secret_key: 'sk_test_abcdefgh1234', webhook_secret: 'whsec_abcdefgh1234' } };
    const view = async () => ((await adminReq('GET', 'settings/')).json().data.providers as Array<{ provider: string; webhook_url: string; webhook_check: unknown }>).find((p) => p.provider === 'stripe')!;
    afterEach(() => setWebhookCheckFetch(undefined));

    it('says so on request, and keeps the answer with the provider\'s settings', async () => {
      await adminReq('PATCH', 'providers/stripe/', keys);
      const address = (await view()).webhook_url;
      endpoints([{ url: address.replace(orgId, 'some-other-environment') }]);
      const res = await adminReq('POST', 'providers/stripe/webhook-check/');
      expect(res.json().data).toMatchObject({ state: 'other_environment', blocks: true, address });
      expect((await view()).webhook_check).toMatchObject({ state: 'other_environment', blocks: true });
      // A connection test afterwards does not lose it
      await adminReq('POST', 'providers/stripe/test/');
      expect((await view()).webhook_check).toMatchObject({ state: 'other_environment' });
    });

    it('is not switched on while the provider sends to another environment, or to none; then it is', async () => {
      await adminReq('PATCH', 'providers/stripe/', keys);
      const address = (await view()).webhook_url;
      endpoints([{ url: address.replace(orgId, 'some-other-environment') }]);
      const refused = await adminReq('PATCH', 'providers/stripe/', { enabled: true });
      expect(refused.statusCode).toBe(422);
      expect(refused.json()).toMatchObject({ code: 'WEBHOOK_NOT_REGISTERED' });
      expect(refused.json().message).toMatch(/was not switched on.*another environment/);
      expect((await prisma.commerceCredential.findFirstOrThrow({ where: { organizationId: orgId } })).enabled).toBe(false);

      endpoints([]);
      expect((await adminReq('PATCH', 'providers/stripe/', { enabled: true })).statusCode).toBe(422);

      endpoints([{ url: address }]);
      const on = await adminReq('PATCH', 'providers/stripe/', { enabled: true });
      expect(on.statusCode).toBe(200);
      expect(on.json().data).toMatchObject({ enabled: true, webhook_check: { state: 'registered', blocks: false } });
      void mine;
    });

    it('what cannot be checked does not block: a restricted key, or a provider that cannot be asked', async () => {
      await adminReq('PATCH', 'providers/stripe/', keys);
      setWebhookCheckFetch(vi.fn(async () => new Response(JSON.stringify({ error: { message: 'no permission' } }), { status: 403 })) as never);
      const on = await adminReq('PATCH', 'providers/stripe/', { enabled: true });
      expect(on.statusCode).toBe(200);
      expect(on.json().data.webhook_check).toMatchObject({ state: 'unknown', blocks: false });
    });
  });

  it('validates credentials: key prefixes, modes, unknown fields and the private key', async () => {
    expect((await adminReq('PATCH', 'providers/stripe/', { credentials: { secret_key: 'nope' } })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/stripe/', { mode: 'test', credentials: { secret_key: 'sk_live_abcdefgh123' } })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/stripe/', { credentials: { other: 'x' } })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/stripe/', { enabled: true })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/amazon_pay/', { credentials: { private_key: 'not a key' } })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/shopify/', { credentials: { store_domain: 'evil.example.com' } })).statusCode).toBe(422);
    expect((await adminReq('PATCH', 'providers/bitcoin/', {})).statusCode).toBe(404);
    expect((await adminReq('PATCH', 'providers/stripe/', { mode: 'live', credentials: { secret_key: 'sk_live_abcdefgh123' } })).statusCode).toBe(200);
  });

  it('refuses live modes and keys when COMMERCE_TEST_ONLY=true, and stops using stored live settings', async () => {
    await seedCatalog();
    await enable('stripe', { secret_key: 'sk_live_51LiveKeyValue0001', webhook_secret: STRIPE_WHSEC }, 'live');
    vi.stubEnv('COMMERCE_TEST_ONLY', 'true');
    const live = await adminReq('PATCH', 'providers/stripe/', { mode: 'live' });
    expect(live.statusCode).toBe(422);
    expect(live.json().code).toBe('COMMERCE_TEST_ONLY');
    expect((await adminReq('PATCH', 'providers/paypal/', { mode: 'live', credentials: { client_id: 'abc' } })).json().code).toBe('COMMERCE_TEST_ONLY');
    expect((await adminReq('PATCH', 'providers/amazon_pay/', { mode: 'test', credentials: { public_key_id: 'LIVE-AAAA' } })).json().code).toBe('COMMERCE_TEST_ONLY');
    const settings = (await adminReq('GET', 'settings/')).json().data;
    expect(settings.test_only).toBe(true);
    expect(settings.providers[0].blocked_reason).toMatch(/refused/);
    const q = (await pub('POST', 'quote/', cart)).json().data;
    expect(q.providers).toEqual([]);
    expect(q.test_mode).toBe(true);
    const res = await pub('POST', 'checkout/', checkoutBody('stripe'));
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('PROVIDER_NOT_ENABLED');
    expect(calls).toHaveLength(0);
  });

  it('runs connection tests and keeps the result', async () => {
    await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    onFetch(/api\.stripe\.com\/v1\/checkout\/sessions\?limit=1/, { body: { data: [] } });
    const ok = await adminReq('POST', 'providers/stripe/test/', {});
    expect(ok.json().data).toEqual({ ok: true, message: 'Connected to Stripe (test mode).' });
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe(`Bearer ${STRIPE_KEY}`);
    const s = (await adminReq('GET', 'settings/')).json().data.providers[0];
    expect(s.last_test).toMatchObject({ ok: true, message: 'Connected to Stripe (test mode).' });
    expect((await adminReq('POST', 'providers/paypal/test/', {})).json().data.ok).toBe(false);
  });

  // --- Stripe: checkout, webhooks, state machine, stock ----------------------------------------------

  it('Stripe: checkout records a pending order, the signed webhook pays it once and decrements stock', async () => {
    await seedCatalog();
    await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    onFetch(/api\.stripe\.com\/v1\/checkout\/sessions$/, { body: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' } });

    const res = await pub('POST', 'checkout/', checkoutBody('stripe'), { 'x-loomwork-visitor-ip': '203.0.113.9' });
    expect(res.statusCode, res.body).toBe(201);
    const { data } = res.json();
    expect(data).toEqual({ order_id: expect.any(String), token: expect.any(String), provider: 'stripe', redirect_url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    const sent = new URLSearchParams(String(calls[0]!.init!.body));
    expect(sent.get('success_url')).toBe(`https://shop.test/thanks/${data.order_id}?token=${encodeURIComponent(data.token)}`);
    expect(sent.get('line_items[0][price_data][unit_amount]')).toBe('1800');
    expect(sent.get('metadata[loomwork_order_id]')).toBe(data.order_id);

    let order = await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } });
    expect(order).toMatchObject({ status: 'pending', provider: 'stripe', providerRef: 'cs_test_1', currency: 'USD', subtotal: 3600, total: 3600, testMode: true, email: 'ada@example.com' });
    expect(order.tokenHash).not.toBe(data.token);
    expect((await pub('GET', `orders/${data.order_id}/status/?token=${encodeURIComponent(data.token)}`)).json()).toEqual({ data: { status: 'pending', test_mode: true } });
    expect((await pub('GET', `orders/${data.order_id}/status/?token=wrong`)).statusCode).toBe(404);
    expect(webhookEvents()).toEqual(['order.created']);

    const event = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', livemode: false, data: { object: { id: 'cs_test_1', object: 'checkout.session', payment_status: 'paid', payment_intent: 'pi_1', metadata: { loomwork_order_id: data.order_id }, customer_details: { email: 'ada@example.com', name: 'Ada L' }, shipping_details: { name: 'Ada L', address: { line1: '1 Main', city: 'Portland', state: 'OR', postal_code: '97201', country: 'US' } } } } });
    const hook = (body: string, sig = signStripePayload(body, STRIPE_WHSEC)) =>
      app.inject({ method: 'POST', url: `/v2/commerce/webhooks/stripe/${orgId}`, headers: { 'content-type': 'application/json', 'stripe-signature': sig }, payload: body });

    expect((await hook(event, signStripePayload(event, 'whsec_wrong'))).statusCode).toBe(400);
    expect((await hook(event, signStripePayload(event, STRIPE_WHSEC, Math.floor(Date.now() / 1000) - 3600))).statusCode).toBe(400);
    const ok = await hook(event);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ received: true });
    const replay = await hook(event);
    expect(replay.json()).toEqual({ received: true, duplicate: true });

    order = await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } });
    expect(order).toMatchObject({ status: 'paid', name: 'Ada L', providerData: { payment_intent: 'pi_1' } });
    expect(order.paidAt).not.toBeNull();
    expect(order.shippingAddress).toMatchObject({ line1: '1 Main', region: 'OR', country: 'US' });
    expect(webhookEvents()).toEqual(['order.created', 'order.paid']);
    const payload = (add.mock.calls[1]![1] as { payload: { data: { order: Record<string, unknown> } } }).payload.data.order;
    expect(payload).toMatchObject({ id: data.order_id, status: 'paid', total: 3600 });
    expect(JSON.stringify(payload)).not.toContain('ada@example.com');

    // Stock went from 5 to 3 in the published version; untracked variants are untouched
    const versions = await prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId: orgId } } });
    const guji = versions.find((v) => (v.fields as { slug?: string }).slug === 'ethiopia-guji')!;
    const vs = (guji.fields as { variants: Array<{ sku: string; stock: number | null }> }).variants;
    expect(vs.find((v) => v.sku === 'EO-GUJI-340-WB')!.stock).toBe(3);
    expect(vs.find((v) => v.sku === 'EO-GUJI-340-GR')!.stock).toBeNull();
    expect((await pub('GET', `orders/${data.order_id}/status/?token=${encodeURIComponent(data.token)}`)).json().data.status).toBe('paid');

    // Refund through charge.refunded (matched by payment intent)
    const refund = JSON.stringify({ id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', refunded: true, payment_intent: 'pi_1' } } });
    expect((await hook(refund)).statusCode).toBe(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } })).status).toBe('refunded');
    // A late expiry can't move a refunded order
    const expired = JSON.stringify({ id: 'evt_3', type: 'checkout.session.expired', data: { object: { id: 'cs_test_1', metadata: { loomwork_order_id: data.order_id } } } });
    await hook(expired);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } })).status).toBe('refunded');
    expect(webhookEvents()).toEqual(['order.created', 'order.paid', 'order.refunded']);
    const types = (await prisma.orderEvent.findMany({ where: { orderId: data.order_id }, orderBy: { createdAt: 'asc' } })).map((e) => e.type);
    expect(types).toEqual(['created', 'status_changed', 'stock_decremented', 'status_changed', 'webhook_ignored']);
  });

  it('Stripe: 409 QUOTE_CHANGED when the re-quote has problems, 502 PROVIDER_ERROR with a safe message', async () => {
    await seedCatalog();
    await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    const changed = await pub('POST', 'checkout/', { ...checkoutBody('stripe'), lines: [{ sku: 'EO-GUJI-1KG-WB', quantity: 1 }] });
    expect(changed.statusCode).toBe(409);
    expect(changed.json()).toMatchObject({ code: 'QUOTE_CHANGED', details: { problems: [{ sku: 'EO-GUJI-1KG-WB', code: 'OUT_OF_STOCK', available: 0 }] } });
    expect(await prisma.order.count()).toBe(0);

    onFetch(/api\.stripe\.com/, { status: 401, body: { error: { message: `Invalid API Key provided: ${STRIPE_KEY}` } } });
    const failed = await pub('POST', 'checkout/', checkoutBody('stripe'));
    expect(failed.statusCode).toBe(502);
    expect(failed.json().code).toBe('PROVIDER_ERROR');
    expect(failed.body).not.toContain('sk_test');
    expect(logged).not.toContain(STRIPE_KEY);
    expect((await prisma.order.findFirstOrThrow()).status).toBe('failed');
    expect((await pub('POST', 'checkout/', checkoutBody('paypal'))).json().code).toBe('PROVIDER_NOT_ENABLED');
    expect((await pub('POST', 'checkout/', { ...checkoutBody('stripe'), success_url: 'javascript:alert(1)' })).statusCode).toBe(422);
  });

  it('rate-limits checkout per forwarded visitor IP', async () => {
    await seedCatalog();
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await pub('POST', 'checkout/', checkoutBody('paypal'), { 'x-loomwork-visitor-ip': '198.51.100.7' })).statusCode;
    expect(last).toBe(429);
    expect((await pub('POST', 'checkout/', checkoutBody('paypal'), { 'x-loomwork-visitor-ip': '198.51.100.8' })).statusCode).toBe(422);
  });

  // --- PayPal ----------------------------------------------------------------------------------------

  it('PayPal: create, capture on the server (idempotent), webhooks verified with PayPal', async () => {
    await seedCatalog();
    await enable('paypal', { client_id: 'AcLientId', client_secret: 'PayPalSecretValue0001', webhook_id: 'WH-77' });
    onFetch(/oauth2\/token/, { body: { access_token: 'A21' } });
    onFetch(/\/v2\/checkout\/orders$/, { status: 201, body: { id: 'PP-ORDER-1' } });
    onFetch(/\/capture$/, { status: 201, body: { status: 'COMPLETED', payer: { email_address: 'p@example.com' }, purchase_units: [{ payments: { captures: [{ id: 'CAP-1', status: 'COMPLETED', amount: { value: '36.00', currency_code: 'USD' } }] } }] } });
    onFetch(/verify-webhook-signature/, (_u, init) => ({ body: { verification_status: String(init?.body).includes('"transmission_sig":"good"') ? 'SUCCESS' : 'FAILURE' } }));

    const res = await pub('POST', 'checkout/', checkoutBody('paypal'));
    expect(res.statusCode, res.body).toBe(201);
    const { data } = res.json();
    expect(data).toMatchObject({ provider: 'paypal', redirect_url: null, paypal_order_id: 'PP-ORDER-1', client_id: 'AcLientId' });
    expect(calls.every((c) => c.url.startsWith('https://api-m.sandbox.paypal.com/'))).toBe(true);

    expect((await pub('POST', 'checkout/paypal/capture/', { order_id: data.order_id, token: 'bad' })).statusCode).toBe(404);
    const cap = await pub('POST', 'checkout/paypal/capture/', { order_id: data.order_id, token: data.token });
    expect(cap.json()).toEqual({ data: { status: 'paid', test_mode: true } });
    const captures = calls.filter((c) => c.url.endsWith('/capture')).length;
    expect((await pub('POST', 'checkout/paypal/capture/', { order_id: data.order_id, token: data.token })).json().data.status).toBe('paid');
    expect(calls.filter((c) => c.url.endsWith('/capture')).length).toBe(captures);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } })).providerData).toMatchObject({ capture_id: 'CAP-1' });

    const evt = JSON.stringify({ id: 'WH-EVT-9', event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { id: 'REF-1', custom_id: data.order_id, links: [{ rel: 'up', href: 'https://api.paypal.com/v2/payments/captures/CAP-1' }] } });
    const headers = (sig: string) => ({ 'content-type': 'application/json', 'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api.sandbox.paypal.com/c', 'paypal-transmission-id': 't', 'paypal-transmission-sig': sig, 'paypal-transmission-time': new Date().toISOString() });
    expect((await app.inject({ method: 'POST', url: `/v2/commerce/webhooks/paypal/${orgId}`, headers: headers('bad'), payload: evt })).statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: `/v2/commerce/webhooks/paypal/${orgId}`, headers: headers('good'), payload: evt });
    expect(ok.json()).toEqual({ received: true });
    expect((await app.inject({ method: 'POST', url: `/v2/commerce/webhooks/paypal/${orgId}`, headers: headers('good'), payload: evt })).json().duplicate).toBe(true);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } })).status).toBe('refunded');
  });

  // --- Shopify ---------------------------------------------------------------------------------------

  it('Shopify: cartCreate with mapped variants, then the order webhook pays (matched by attribute) or creates the order', async () => {
    await seedCatalog();
    await enable('shopify', { store_domain: 'ember-demo.myshopify.com', storefront_access_token: 'StorefrontTokenValue0001', webhook_secret: 'ShopifySecret0001' });
    onFetch(/myshopify\.com\/api\//, { body: { data: { cartCreate: { cart: { id: 'gid://shopify/Cart/1', checkoutUrl: 'https://ember-demo.myshopify.com/cart/c/1' }, userErrors: [] } } } });
    expect((await pub('POST', 'checkout/', { ...checkoutBody('shopify'), lines: [{ sku: 'EO-GUJI-340-GR', quantity: 1 }] })).statusCode).toBe(422);
    const res = await pub('POST', 'checkout/', checkoutBody('shopify'));
    expect(res.statusCode, res.body).toBe(201);
    const { data } = res.json();
    expect(data.redirect_url).toBe('https://ember-demo.myshopify.com/cart/c/1');
    const vars = JSON.parse(String(calls.at(-1)!.init!.body)).variables.input;
    expect(vars.lines).toEqual([{ merchandiseId: 'gid://shopify/ProductVariant/111', quantity: 2 }]);
    expect(vars.attributes).toEqual([{ key: 'loomwork_order_id', value: data.order_id }]);

    const send = (order: object, id: string, secret = 'ShopifySecret0001') => {
      const body = JSON.stringify(order);
      return app.inject({ method: 'POST', url: `/v2/commerce/webhooks/shopify/${orgId}`, headers: { 'content-type': 'application/json', 'x-shopify-topic': 'orders/paid', 'x-shopify-webhook-id': id, 'x-shopify-hmac-sha256': signShopifyPayload(body, secret) }, payload: body });
    };
    const shopOrder = { id: 5001, test: true, currency: 'USD', financial_status: 'paid', email: 'c@example.com', subtotal_price: '36.00', total_tax: '0.00', total_price: '41.00', total_shipping_price_set: { shop_money: { amount: '5.00' } }, note_attributes: [{ name: 'loomwork_order_id', value: data.order_id }], line_items: [{ sku: 'EO-GUJI-340-WB', title: 'Ethiopia Guji', quantity: 2, price: '18.00' }], shipping_address: { name: 'Cy', address1: '1 St', city: 'Austin', province_code: 'TX', zip: '78701', country_code: 'US' } };
    expect((await send(shopOrder, 'w1', 'wrong')).statusCode).toBe(400);
    expect((await send(shopOrder, 'w1')).statusCode).toBe(200);
    expect((await send(shopOrder, 'w1')).json().duplicate).toBe(true);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } });
    expect(order).toMatchObject({ status: 'paid', providerRef: '5001', shipping: 500, total: 4100, email: 'c@example.com' });

    // An order Loomwork didn't start becomes a Loomwork order
    await send({ ...shopOrder, id: 5002, note_attributes: [] }, 'w2');
    expect(await prisma.order.findFirst({ where: { providerRef: '5002', status: 'paid' } })).not.toBeNull();

    // Admin detail links to the store's admin
    const detail = (await adminReq('GET', `orders/${data.order_id}/`)).json().data;
    expect(detail.provider_url).toBe('https://ember-demo.myshopify.com/admin/orders/5001');
    expect(detail.shipping_address).toMatchObject({ name: 'Cy', line1: '1 St', region: 'TX', postal_code: '78701', country: 'US' });

    // Test-only installations never record real (non-test) Shopify orders
    vi.stubEnv('COMMERCE_TEST_ONLY', 'true');
    expect((await send({ ...shopOrder, id: 5003, test: false, note_attributes: [] }, 'w3')).json()).toEqual({ received: true, ignored: 'test_only' });
    expect(await prisma.order.findFirst({ where: { providerRef: '5003' } })).toBeNull();
  });

  // --- Amazon Pay ------------------------------------------------------------------------------------

  it('Amazon Pay: signed button payload, server completion on return, SNS-verified IPN', async () => {
    await seedCatalog();
    await enable('amazon_pay', { merchant_id: 'MERCHANT1', public_key_id: 'SANDBOX-KEY1', private_key: privateKey, store_id: 'amzn1.application-oa2-client.1' });
    const res = await pub('POST', 'checkout/', checkoutBody('amazon_pay'));
    expect(res.statusCode, res.body).toBe(201);
    const { data } = res.json();
    expect(data).toMatchObject({ provider: 'amazon_pay', redirect_url: null, amazon_pay: { merchant_id: 'MERCHANT1', public_key_id: 'SANDBOX-KEY1', sandbox: true } });
    expect(JSON.stringify(data)).not.toContain('PRIVATE KEY');
    const payload = JSON.parse(data.amazon_pay.payload);
    expect(payload.paymentDetails.chargeAmount).toEqual({ amount: '36.00', currencyCode: 'USD' });
    const returnUrl = new URL(payload.webCheckoutDetails.checkoutResultReturnUrl);
    expect(returnUrl.pathname).toBe('/v2/commerce/checkout/amazon-pay/return/');
    expect(calls).toHaveLength(0);

    onFetch(/checkoutSessions\/sess-1\/complete$/, { body: { statusDetails: { state: 'Completed' }, chargeId: 'S01-C1', chargePermissionId: 'S01-P1', buyer: { email: 'b@example.com', name: 'Bea' } } });
    const back = await app.inject({ method: 'GET', url: `${returnUrl.pathname}${returnUrl.search}&amazonCheckoutSessionId=sess-1` });
    expect(back.statusCode).toBe(303);
    expect(back.headers.location).toBe(`https://shop.test/thanks/${data.order_id}?token=${encodeURIComponent(data.token)}`);
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toMatch(/^AMZN-PAY-RSASSA-PSS-V2 PublicKeyId=SANDBOX-KEY1/);
    let order = await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } });
    expect(order).toMatchObject({ status: 'paid', providerRef: 'sess-1', email: 'b@example.com' });
    expect((await app.inject({ method: 'GET', url: `${returnUrl.pathname}?order_id=${data.order_id}&token=bad` })).statusCode).toBe(404);

    // IPN: a refund, verified against the SNS signing certificate
    onFetch(/sns\.us-east-1\.amazonaws\.com/, { body: publicKey });
    onFetch(/\/refunds\/S01-R1$/, { body: { statusDetails: { state: 'Refunded' }, chargeId: 'S01-C1' } });
    const msg: Record<string, unknown> = {
      Type: 'Notification', MessageId: 'sns-1', TopicArn: 'arn:aws:sns:us-east-1:1:t', Timestamp: new Date().toISOString(), SignatureVersion: '2',
      SigningCertURL: 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-x.pem',
      Message: JSON.stringify({ MerchantID: 'MERCHANT1', ObjectType: 'REFUND', ObjectId: 'S01-R1', ChargePermissionId: 'S01-P1', NotificationType: 'STATE_CHANGE' }),
    };
    msg.Signature = signSnsMessage(msg, privateKey);
    const ipn = (m: object) => app.inject({ method: 'POST', url: `/v2/commerce/webhooks/amazon-pay/${orgId}`, headers: { 'content-type': 'text/plain' }, payload: JSON.stringify(m) });
    expect((await ipn({ ...msg, MessageId: 'sns-2' })).statusCode).toBe(400);
    expect((await ipn(msg)).json()).toEqual({ received: true });
    expect((await ipn(msg)).json().duplicate).toBe(true);
    order = await prisma.order.findUniqueOrThrow({ where: { id: data.order_id } });
    expect(order.status).toBe('refunded');
  });

  // --- Admin orders ------------------------------------------------------------------------------------

  it('lists, filters, updates and exports orders (CSV safe from formulas)', async () => {
    const mk = (over: object) =>
      prisma.order.create({ data: { organizationId: orgId, tokenHash: Math.random().toString(36), provider: 'stripe', currency: 'USD', subtotal: 1800, total: 1800, lines: [{ sku: 'A', title: 'A', variant_title: 'A', quantity: 2, unit_price: 900, total: 1800 }], testMode: true, ...over } });
    const a = await mk({ status: 'paid', email: 'ada@example.com', name: '=HYPERLINK("http://x")' });
    await mk({ status: 'pending', email: 'bo@example.com', provider: 'paypal' });
    const other = await createOrganization('other');
    await prisma.order.create({ data: { organizationId: other.id, tokenHash: 'x', provider: 'stripe', currency: 'USD', subtotal: 1, total: 1, lines: [] } });

    const list = (await adminReq('GET', 'orders/')).json();
    expect(list.meta).toEqual({ count: 2, previous_page: null, next_page: null });
    expect(list.data[0]).toHaveProperty('item_count');
    expect((await adminReq('GET', 'orders/?status=paid')).json().data.map((o: { id: string }) => o.id)).toEqual([a.id]);
    expect((await adminReq('GET', 'orders/?provider=paypal')).json().meta.count).toBe(1);
    expect((await adminReq('GET', 'orders/?q=ADA@')).json().meta.count).toBe(1);
    expect((await adminReq('GET', 'orders/?status=bogus')).statusCode).toBe(422);

    // Search also finds a SKU on any line (exact, or typed in lower case)
    const sku = await mk({ status: 'paid', email: null, lines: [{ sku: 'X', quantity: 1 }, { sku: 'EO-GUJI-340-WB', title: 'Guji', quantity: 1, unit_price: 2100, total: 2100 }] });
    const bySku = (q: string) => adminReq('GET', `orders/?q=${encodeURIComponent(q)}`).then((r) => r.json().data.map((o: { id: string }) => o.id));
    expect(await bySku('EO-GUJI-340-WB')).toEqual([sku.id]);
    expect(await bySku('eo-guji-340-wb')).toEqual([sku.id]);
    expect(await bySku('EO-GUJI')).toEqual([]);
    await prisma.order.delete({ where: { id: sku.id } });

    const detail = (await adminReq('GET', `orders/${a.id}/`)).json().data;
    expect(detail).toMatchObject({ id: a.id, status: 'paid', fulfillment_status: 'unfulfilled', item_count: 2, provider_url: 'https://dashboard.stripe.com/test/payments', lines: [{ sku: 'A', quantity: 2, unit_price: 900, total: 1800 }], events: [] });
    const upd = await adminReq('PATCH', `orders/${a.id}/`, { fulfillment_status: 'fulfilled', notes: 'Shipped with UPS' });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().data).toMatchObject({ fulfillment_status: 'fulfilled', notes: 'Shipped with UPS' });
    expect(upd.json().data.events.map((e: { type: string; actor: string; message: string }) => [e.type, e.actor, e.message])).toEqual([
      ['fulfillment_changed', 'sam@example.com', 'Fulfillment changed from unfulfilled to fulfilled.'],
      ['notes_changed', 'sam@example.com', 'Notes updated.'],
    ]);
    expect(webhookEvents()).toEqual(['order.fulfilled']);
    expect((await adminReq('PATCH', `orders/${a.id}/`, { status: 'refunded' })).statusCode).toBe(422);
    expect((await adminReq('GET', `orders/nope/`)).statusCode).toBe(404);

    const csv = await adminReq('GET', 'orders/export.csv?status=paid');
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="orders-/);
    expect(csv.body.split('\r\n')[0]).toBe('id,created_at,status,fulfillment_status,provider,provider_ref,test_mode,currency,subtotal,tax,shipping,total,email,name,items,notes');
    expect(csv.body).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv.body.trim().split('\r\n')).toHaveLength(2);
  });

  // --- Transfer --------------------------------------------------------------------------------------

  it('exports the catalog as content and never orders, credentials or provider events', async () => {
    await seedCatalog();
    await enable('stripe', { secret_key: STRIPE_KEY, webhook_secret: STRIPE_WHSEC });
    await prisma.order.create({ data: { organizationId: orgId, tokenHash: 't', provider: 'stripe', currency: 'USD', subtotal: 1, total: 1, lines: [], email: 'secret-buyer@example.com' } });
    await prisma.commerceWebhookEvent.create({ data: { organizationId: orgId, provider: 'stripe', eventId: 'evt_secret', type: 'x' } });
    const pkg = await exportPackage(orgId);
    expect(pkg.collections.map((c) => c.key).sort()).toEqual(['product-categories', 'products']);
    expect(pkg.collection_items.length).toBe(5);
    const all = JSON.stringify(pkg);
    for (const s of ['secret-buyer@example.com', 'evt_secret', STRIPE_KEY, 'tokenHash', 'sealed']) expect(all).not.toContain(s);
  });

  it.skipIf(!fs.existsSync(EMBER))('serves the Ember & Oak sample catalog (coffees with variants and brewing gear)', { timeout: 120_000 }, async () => {
    resetStorageDriver(memoryStorage().driver);
    const pkg = JSON.parse(fs.readFileSync(EMBER, 'utf8')) as LoomworkPackage;
    const report = await importPackage(orgId, pkg);
    expect(report.warnings).toEqual([]);
    expect((await adminReq('GET', 'settings/')).json().data.catalog).toEqual({ installed: true, missing: [] });
    const list = (await pub('GET', 'products/?page_size=100')).json();
    expect(list.meta.count).toBe(16);
    const guji = list.data.find((p: { slug: string }) => p.slug === 'guji-highlands');
    expect(guji.variants).toHaveLength(4);
    expect(guji.variants[0]).toMatchObject({ sku: 'EO-ETH-GUJ-340-WB', price: 2100, currency: 'USD', options: { size: '340 g', grind: 'Whole bean' } });
    expect(guji.images[0].url).not.toContain('samples.loomwork.local');
    expect((await pub('GET', 'products/?category=brewing-gear')).json().meta.count).toBe(4);
    const q = (await pub('POST', 'quote/', { lines: [{ sku: 'EO-ETH-GUJ-1KG-WB', quantity: 1 }, { sku: 'EO-GEAR-KETTLE', quantity: 1 }] })).json().data;
    expect(q.problems).toEqual([]);
    expect(q.subtotal).toBe(guji.variants[2].price + 5400);
  });
});
