/**
 * Commerce (spec 057).
 *
 * Public (read key; sites call these server-to-server and forward the visitor's IP in X-Forwarded-For):
 *   GET  /v2/commerce/products/                       published, active products with variants
 *   GET  /v2/commerce/products/:slug/                 one product with description, related products and SEO
 *   POST /v2/commerce/quote/                          re-price a cart from the published catalog
 *   POST /v2/commerce/checkout/                       start a provider checkout and record a pending order
 *   POST /v2/commerce/checkout/paypal/capture/        capture an approved PayPal order
 *   GET  /v2/commerce/orders/:id/status/?token=       paid or pending, for the success page
 * Browser redirect (order token):
 *   GET  /v2/commerce/checkout/amazon-pay/return/     Amazon Pay's checkoutResultReturnUrl: complete, then redirect
 * Provider webhooks (no key; signature-verified):
 *   POST /v2/commerce/webhooks/:provider/:environmentRef
 * Admin (write key): /v2/admin/commerce/...           settings, providers, catalog install, orders
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import {
  assertVisitorLimits,
  CHECKOUT_SHARED_LIMIT,
  CHECKOUT_VISITOR_LIMIT,
  QUOTE_SHARED_LIMIT,
  QUOTE_VISITOR_LIMIT,
  shouldRefundLimit,
  STATUS_SHARED_LIMIT,
  STATUS_VISITOR_LIMIT,
} from '../forms/visitor.js';
import { actorOf } from '../forms/actor.js';
import { listProducts, loadCatalog, productDetail } from './catalog.js';
import { amazonPayReturn, capturePayPal, checkout, orderStatus, quote } from './checkout.js';
import { handleProviderWebhook } from './provider-webhooks.js';
import { catalogStatus, installCatalog } from './catalog-install.js';
import { clearSettings, getProviderView, getSettings, isProvider, providerConfig, recordTest, updateSettings } from './credentials.js';
import { exportOrdersCsv, getOrder, listOrders, updateOrder, type FormatContext } from './orders.js';
import { ProviderError, redact, type Provider } from './providers/http.js';
import { testStripe, type StripeCredentials } from './providers/stripe.js';
import { testPayPal, type PayPalCredentials } from './providers/paypal.js';
import { testShopify, type ShopifyCredentials } from './providers/shopify.js';
import { testAmazonPay, type AmazonPayCredentials } from './providers/amazon-pay.js';
import { checkProviderWebhook, recordWebhookCheck, type WebhookCheck } from './webhook-check.js';

export const CHECKOUT_RATE_LIMIT = CHECKOUT_VISITOR_LIMIT;
const WEBHOOK_RATE_LIMIT = { max: 600, timeWindow: 60 * 1000 };

const dual = (visitor: { max: number; timeWindow: number }, shared: { max: number; timeWindow: number }) => ({
  visitorMax: visitor.max,
  sharedMax: shared.max,
  timeWindow: visitor.timeWindow,
});

const publicSecurity = [{ apiKeyQuery: [] }, { bearerAuth: [] }];
const adminSecurity = [{ bearerAuth: [] }, { apiKeyQuery: [] }];

/** This API's public base URL (API_PUBLIC_URL), else as the request reached it. */
export function apiBase(request: FastifyRequest): string {
  const configured = process.env.API_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return `${request.protocol}://${request.headers.host ?? 'localhost'}`;
}

export async function commercePublicRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Commerce'];
  const read = apiAuth('READ');
  const org = (r: FastifyRequest) => r.organization!.id;

  fastify.get(
    '/products/',
    {
      preHandler: read,
      schema: {
        tags,
        security: publicSecurity,
        summary: 'List products',
        description:
          'Published, active products from the `products` collection with variants flattened, availability (`in_stock`, and `stock` when tracked) and `price_range`. Money is integer minor units. Query: `category` (a product category slug), `page`, `page_size` (max 100), `locale`.',
      },
    },
    async (request) => {
      const q = request.query as { category?: string; page?: string; page_size?: string; locale?: string };
      const catalog = await loadCatalog(org(request), { locale: q.locale });
      return listProducts(catalog, { category: q.category, page: Number(q.page) || 1, pageSize: Number(q.page_size) || 20 });
    }
  );

  fastify.get<{ Params: { slug: string } }>(
    '/products/:slug/',
    {
      preHandler: read,
      schema: { tags, security: publicSecurity, summary: 'Get a product', description: 'The list fields plus `description` (HTML), `related` (`{ slug, title, images, price_range }`) and the resolved `seo`. 404 for unknown, unpublished or archived products.' },
    },
    async (request) => {
      const q = request.query as { locale?: string };
      const catalog = await loadCatalog(org(request), { locale: q.locale });
      const data = await productDetail(org(request), catalog, request.params.slug);
      if (!data) throw ApiError.notFound('Product', request.params.slug);
      return { data };
    }
  );

  fastify.post(
    '/quote/',
    {
      preHandler: read,
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Quote a cart',
        description:
          'Body `{ lines: [{ sku, quantity }] }`. Every line is re-priced from the published catalog; client prices are never trusted. Returns `currency`, `subtotal`, `lines` (`sku, quantity, unit_price, total, title, variant_title, image, product_slug`), `problems` (`UNKNOWN_SKU`, `ARCHIVED`, `OUT_OF_STOCK` with `available`, `QUANTITY`, `MIXED_CURRENCY`), the enabled `providers` and `test_mode`. Call on every cart change.',
      },
    },
    async (request) => {
      const ticket = await assertVisitorLimits(request, 'commerce-quote', dual(QUOTE_VISITOR_LIMIT, QUOTE_SHARED_LIMIT));
      try {
        return await quote(org(request), request.body);
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  fastify.post(
    '/checkout/',
    {
      preHandler: read,
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Start a checkout',
        description:
          'Body `{ provider: "stripe"|"paypal"|"shopify"|"amazon_pay", lines, success_url, cancel_url, email?, locale? }`. `{ORDER_ID}` and `{TOKEN}` in the URLs are replaced. The cart is re-quoted, a `pending` order is recorded and the provider session created. 201 `{ order_id, token, provider, redirect_url }`; PayPal adds `paypal_order_id` and `client_id` (redirect_url null; then capture), Amazon Pay adds `amazon_pay: { merchant_id, public_key_id, payload, signature, sandbox }`. Errors: 409 QUOTE_CHANGED (`details.problems`), 422 PROVIDER_NOT_ENABLED, 502 PROVIDER_ERROR (message safe to show), 429 RATE_LIMITED (10 per visitor per 10 minutes, and 120 per key). Send the visitor\'s address in `X-Loomwork-Visitor-IP` (preferred) or `X-Forwarded-For`.',
      },
    },
    async (request, reply) => {
      const ticket = await assertVisitorLimits(request, 'commerce-checkout', dual(CHECKOUT_VISITOR_LIMIT, CHECKOUT_SHARED_LIMIT));
      try {
        const result = await checkout(org(request), request.body, { apiBase: apiBase(request), log: request.log });
        return reply.status(201).send(result);
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  fastify.post(
    '/checkout/paypal/capture/',
    {
      preHandler: read,
      schema: { tags, security: publicSecurity, summary: 'Capture a PayPal order', description: 'Body `{ order_id, token }` after the PayPal buttons\' onApprove. Captures on the server and returns `{ status, test_mode }`. Safe to retry.' },
    },
    async (request) => {
      const ticket = await assertVisitorLimits(request, 'commerce-capture', dual(CHECKOUT_VISITOR_LIMIT, CHECKOUT_SHARED_LIMIT));
      try {
        return await capturePayPal(org(request), request.body, request.log);
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  fastify.get<{ Params: { id: string } }>(
    '/orders/:id/status/',
    {
      preHandler: read,
      schema: { tags, security: publicSecurity, summary: 'Get an order\'s status', description: 'Query `token` (from checkout). Returns `{ status: "pending"|"paid"|"failed"|"canceled"|"refunded", test_mode }` and no personal data; 404 when the id or token is wrong.' },
    },
    async (request) => {
      await assertVisitorLimits(request, 'commerce-status', dual(STATUS_VISITOR_LIMIT, STATUS_SHARED_LIMIT));
      return orderStatus(org(request), request.params.id, (request.query as { token?: string }).token);
    }
  );

  fastify.get(
    '/checkout/amazon-pay/return/',
    {
      config: { rateLimit: { ...STATUS_VISITOR_LIMIT, keyGenerator: (req: FastifyRequest) => `commerce-amazon-return:${req.ip}` } },
      schema: { tags, summary: 'Amazon Pay return (browser redirect)', description: 'Amazon Pay sends the shopper here (`order_id`, `token`, `amazonCheckoutSessionId`). The checkout session is completed on the server, then the shopper is redirected (303) to the site\'s success URL, or the cancel URL when payment did not complete. Needs `API_PUBLIC_URL` when the API is reached through another address.' },
    },
    async (request, reply) => {
      const to = await amazonPayReturn(request.query as Record<string, unknown>, request.log);
      return reply.redirect(to, 303);
    }
  );

  // Provider webhooks need the exact raw body for signature checks
  await fastify.register(async (hooks) => {
    hooks.removeAllContentTypeParsers();
    hooks.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (_req, body, done) => done(null, body));
    hooks.post<{ Params: { provider: string; environmentRef: string } }>(
      '/webhooks/:provider/:environmentRef',
      {
        config: { rateLimit: { ...WEBHOOK_RATE_LIMIT, keyGenerator: (req: FastifyRequest) => `commerce-webhook:${req.ip}` } },
        schema: {
          tags,
          summary: 'Payment provider webhook',
          description:
            'For the providers only. `provider` is `stripe`, `paypal`, `amazon-pay` or `shopify`; `environmentRef` is the environment id shown in Settings → Commerce. No API key: Stripe-Signature, PayPal verify-webhook-signature, the Amazon SNS signature or X-Shopify-Hmac-Sha256 is verified with the environment\'s credentials (400 INVALID_SIGNATURE otherwise). Each provider event is handled once.',
        },
      },
      async (request, reply) => {
        const r = await handleProviderWebhook(
          { provider: request.params.provider, environmentRef: request.params.environmentRef, rawBody: typeof request.body === 'string' ? request.body : '', headers: request.headers },
          { log: request.log }
        );
        return reply.status(r.status).send(r.body);
      }
    );
  });
}

async function formatContext(organizationId: string): Promise<FormatContext> {
  const [shopify, amazon] = await Promise.all([providerConfig(organizationId, 'shopify'), providerConfig(organizationId, 'amazon_pay')]);
  return { shopifyDomain: shopify?.values.store_domain ?? null, amazonRegion: amazon?.values.region ?? null };
}

async function runConnectionTest(organizationId: string, provider: Provider): Promise<{ ok: boolean; message: string }> {
  const cfg = await providerConfig(organizationId, provider);
  if (!cfg) return { ok: false, message: 'Enter the credentials first.' };
  try {
    switch (provider) {
      case 'stripe':
        return { ok: true, message: await testStripe(cfg.values as unknown as StripeCredentials) };
      case 'paypal':
        return { ok: true, message: await testPayPal(cfg.values as unknown as PayPalCredentials, cfg.mode) };
      case 'shopify':
        return { ok: true, message: await testShopify(cfg.values as unknown as ShopifyCredentials) };
      case 'amazon_pay':
        return { ok: true, message: await testAmazonPay(cfg.values as unknown as AmazonPayCredentials, cfg.mode) };
    }
  } catch (e) {
    if (e instanceof ProviderError) return { ok: false, message: `The provider refused the request (${redact(e.detail)}).` };
    return { ok: false, message: 'The connection test failed.' };
  }
}

export async function adminCommerceRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin Commerce'];
  const write = apiAuth('WRITE');
  const org = (r: FastifyRequest) => r.organization!.id;
  const s = (summary: string, description?: string) => ({ tags, security: adminSecurity, summary, ...(description && { description }) });
  type P = { Params: { provider: string } };
  type Id = { Params: { id: string } };
  const providerOf = (p: string): Provider => {
    if (!isProvider(p)) throw ApiError.notFound('Provider', p);
    return p;
  };

  fastify.get('/settings/', { preHandler: write, schema: s('Commerce settings', 'Test-only state, the catalog template state (`catalog: { installed, missing }`) and each provider: `enabled`, `mode`, `credentials` (`{ set, last4 }` per field; values are never returned), `webhook_url`, `webhook_events` and `last_test`.') }, async (request) => ({
    data: await getSettings(org(request), apiBase(request), await catalogStatus(org(request))),
  }));

  fastify.patch<P>(
    '/providers/:provider/',
    { preHandler: write, schema: s('Update a provider', 'Body `{ enabled?, mode?: "test"|"live", credentials?: { <field>: string | null } }` (null or "" clears a field). Values are sealed (AES-256-GCM) and never returned or logged. 422 COMMERCE_TEST_ONLY when COMMERCE_TEST_ONLY=true and a live mode or live key is sent; 422 when enabling without the required fields.') },
    async (request) => {
      const provider = providerOf(request.params.provider);
      // Switching a provider on: it must know this environment's webhook address, or payments taken here would
      // never be marked as paid (spec 064 §7.3). What cannot be checked does not block.
      let checked: WebhookCheck | null = null;
      await updateSettings(org(request), provider, request.body, async (values) => {
        checked = await checkProviderWebhook(org(request), provider, apiBase(request), values);
        if (checked.blocks) {
          throw new ApiError({ status: 422, code: 'WEBHOOK_NOT_REGISTERED', message: `${provider} was not switched on. ${checked.message}`, details: { webhook_check: checked } });
        }
      });
      if (checked) await recordWebhookCheck(org(request), provider, checked);
      return { data: await getProviderView(org(request), provider, apiBase(request)) };
    }
  );

  fastify.delete<P>('/providers/:provider/', { preHandler: write, schema: s('Remove a provider\'s settings and credentials') }, async (request, reply) => {
    await clearSettings(org(request), providerOf(request.params.provider));
    return reply.status(204).send();
  });

  fastify.post<P>('/providers/:provider/test/', { preHandler: write, schema: s('Test a provider connection', 'A harmless authenticated call to the provider (Stripe: list one checkout session; PayPal: an OAuth token; Shopify: the shop name; Amazon Pay: a signed read). Returns `{ ok, message }`; the result is kept as `last_test`.') }, async (request) => {
    const provider = providerOf(request.params.provider);
    const result = await runConnectionTest(org(request), provider);
    await recordTest(org(request), provider, result);
    return { data: result };
  });

  fastify.post<P>('/providers/:provider/webhook-check/', { preHandler: write, schema: s('Check a provider\'s webhook address', 'Asks the provider whether it has this environment\'s webhook address registered (Stripe: lists its webhook endpoints with the stored key). `state` is `registered`, `missing_events`, `disabled`, `not_registered`, `other_environment` (the account sends to another environment), `unknown` (could not be checked) or `unsupported`. A provider cannot be switched on while `blocks` is true.') }, async (request) => {
    const provider = providerOf(request.params.provider);
    const check = await checkProviderWebhook(org(request), provider, apiBase(request));
    await recordWebhookCheck(org(request), provider, check);
    request.auditContext = { ...request.auditContext, metadata: { state: check.state, blocks: check.blocks } };
    return { data: check };
  });

  fastify.post('/catalog/install/', { preHandler: write, schema: s('Install the Commerce catalog template', 'Creates the `products` and `product-categories` collections, or adds missing template fields to existing ones (nothing is removed). Idempotent. Returns `{ created, updated, installed, missing }`.') }, async (request) => ({
    data: await installCatalog(org(request)),
  }));

  fastify.get('/orders/', { preHandler: write, schema: s('List orders', 'Newest first. Filters: `status`, `fulfillment_status`, `provider`, `test_mode`, `from`, `to` (dates or date-times), `q` (part of the id, email, name or provider reference, or an exact SKU on any line). Pages: `page`, `page_size` (max 100).') }, async (request) =>
    listOrders(org(request), request.query as Record<string, unknown>, await formatContext(org(request)))
  );

  for (const path of ['/orders/export.csv', '/orders/export.csv/']) {
    fastify.get(path, { preHandler: write, schema: { ...s('Export orders as CSV', 'Same filters as the list (up to 10,000 orders). Amounts are minor units. Cells a spreadsheet would run as a formula are prefixed with a single quote.'), ...(path.endsWith('/') && { hide: true }) } }, async (request, reply) => {
      const body = await exportOrdersCsv(org(request), request.query as Record<string, unknown>);
      reply.header('content-disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
      reply.type('text/csv; charset=utf-8');
      return body;
    });
  }

  fastify.get<Id>('/orders/:id/', { preHandler: write, schema: s('Get an order', 'With lines, totals, customer, shipping address, `provider_url` and the timeline (`events`).') }, async (request) => ({
    data: await getOrder(org(request), request.params.id, await formatContext(org(request))),
  }));

  fastify.patch<Id>('/orders/:id/', { preHandler: write, schema: s('Update an order', 'Body `{ fulfillment_status?: "unfulfilled"|"fulfilled"|"returned", notes? }`. Recorded on the timeline with the actor; `fulfilled` fires `order.fulfilled`.') }, async (request) => ({
    data: await updateOrder(org(request), request.params.id, request.body, actorOf(request), await formatContext(org(request))),
  }));
}
