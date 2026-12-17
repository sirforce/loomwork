/**
 * Quote, checkout, PayPal capture, the Amazon Pay return, and order status (spec 057 §2, public).
 */
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { getStoredSite } from '../seo/site.service.js';
import { loadCatalog } from './catalog.js';
import { publicLine, quoteLines, parseLines, type Quote } from './quote.js';
import { enabledProviders, isTestOnly, providerConfig, blockedReason, type ProviderConfig } from './credentials.js';
import { createOrder, mergeProviderData, tokenMatches, transitionOrder, type OrderLine } from './orders.js';
import { PROVIDERS, ProviderError, redact, type CheckoutInput, type Provider } from './providers/http.js';
import { createStripeSession, type StripeCredentials } from './providers/stripe.js';
import { createPayPalOrder, capturePayPalOrder, type PayPalCredentials } from './providers/paypal.js';
import { amazonButtonPayload, completeAmazonCheckout, signButtonPayload, type AmazonPayCredentials } from './providers/amazon-pay.js';
import { createShopifyCart, type ShopifyCredentials } from './providers/shopify.js';

export interface Logger {
  warn: (obj: object, msg?: string) => void;
}

const SHOPPER = 'shopper';

export async function quote(organizationId: string, body: unknown, opts: { locale?: string | undefined } = {}) {
  const lines = parseLines(body);
  const [catalog, providers] = await Promise.all([loadCatalog(organizationId, opts), enabledProviders(organizationId)]);
  const q = quoteLines(catalog, lines);
  return {
    data: {
      currency: q.currency,
      subtotal: q.subtotal,
      lines: q.lines.map(publicLine),
      problems: q.problems,
      providers: providers.map((p) => p.provider),
      test_mode: isTestOnly() || providers.every((p) => p.mode === 'test'),
    },
  };
}

const urlString = z
  .string()
  .trim()
  .max(2000)
  .refine((s) => {
    try {
      const u = new URL(s.replace(/\{(ORDER_ID|TOKEN)\}/g, 'x'));
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Must be an http(s) URL');

const checkoutSchema = z.object({
  provider: z.enum(PROVIDERS),
  lines: z.array(z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number() })).min(1, 'The cart is empty').max(100),
  success_url: urlString,
  cancel_url: urlString,
  email: z.string().trim().email().max(320).optional(),
  locale: z.string().trim().max(20).optional(),
});

function validation(error: z.ZodError) {
  const errors: Record<string, string[]> = {};
  for (const i of error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
  return ApiError.validationError(errors);
}

/** Replace {ORDER_ID} and {TOKEN} (also URL-encoded) in a site URL. */
export function fillUrl(url: string, orderId: string, token: string): string {
  return url
    .replace(/\{ORDER_ID\}|%7BORDER_ID%7D/gi, encodeURIComponent(orderId))
    .replace(/\{TOKEN\}|%7BTOKEN%7D/gi, encodeURIComponent(token));
}

const notEnabled = (provider: string) => new ApiError({ status: 422, code: 'PROVIDER_NOT_ENABLED', message: `${provider} checkout is not enabled for this site.` });
const providerError = (e: ProviderError) => new ApiError({ status: 502, code: 'PROVIDER_ERROR', message: e.message });

function orderLines(q: Quote): OrderLine[] {
  return q.lines.map((l) => ({ sku: l.sku, title: l.title, variant_title: l.variant_title, product_slug: l.product_slug, quantity: l.quantity, unit_price: l.unit_price, total: l.total, tracked: l.tracked }));
}

export interface CheckoutContext {
  /** Base URL of this API as the shopper's browser reaches it (for the Amazon Pay return). */
  apiBase: string;
  log?: Logger | undefined;
}

export async function checkout(organizationId: string, body: unknown, ctx: CheckoutContext) {
  const parsed = checkoutSchema.safeParse(body ?? {});
  if (!parsed.success) throw validation(parsed.error);
  const input = parsed.data;
  const cfg = await providerConfig(organizationId, input.provider);
  if (!cfg || !cfg.enabled || blockedReason(cfg)) throw notEnabled(input.provider);

  const catalog = await loadCatalog(organizationId, { locale: undefined });
  const q = quoteLines(catalog, input.lines);
  if (q.problems.length || !q.lines.length || !q.currency) {
    throw new ApiError({ status: 409, code: 'QUOTE_CHANGED', message: 'The cart changed: review it and try again.', details: { problems: q.problems } });
  }
  if (input.provider === 'shopify') {
    const missing = q.lines.filter((l) => !l.shopify_variant_id).map((l) => l.sku);
    if (missing.length) throw ApiError.validationError({ lines: [`These items can't be bought with Shopify checkout: ${missing.join(', ')}`] });
  }

  const testMode = cfg.mode === 'test';
  const { order, token } = await createOrder(organizationId, {
    provider: input.provider,
    currency: q.currency,
    subtotal: q.subtotal,
    lines: orderLines(q),
    testMode,
    email: input.email ?? null,
    successUrl: input.success_url,
    cancelUrl: input.cancel_url,
  }, SHOPPER);

  const site = await getStoredSite(organizationId).catch(() => ({}) as { name?: string | null });
  const providerInput: CheckoutInput = {
    orderId: order.id,
    currency: q.currency,
    subtotal: q.subtotal,
    lines: q.lines,
    successUrl: fillUrl(input.success_url, order.id, token),
    cancelUrl: fillUrl(input.cancel_url, order.id, token),
    email: input.email,
    locale: input.locale,
    storeName: (site as { name?: string | null }).name ?? undefined,
  };

  const base = { order_id: order.id, token, provider: input.provider };
  try {
    switch (input.provider) {
      case 'stripe': {
        const s = await createStripeSession(cfg.values as unknown as StripeCredentials, providerInput);
        await prisma.order.update({ where: { id: order.id }, data: { providerRef: s.id } });
        return { data: { ...base, redirect_url: s.url } };
      }
      case 'paypal': {
        const p = await createPayPalOrder(cfg.values as unknown as PayPalCredentials, cfg.mode, providerInput);
        await prisma.order.update({ where: { id: order.id }, data: { providerRef: p.id } });
        return { data: { ...base, redirect_url: null, paypal_order_id: p.id, client_id: cfg.values.client_id } };
      }
      case 'shopify': {
        const c = await createShopifyCart(cfg.values as unknown as ShopifyCredentials, providerInput);
        await mergeProviderData(order, { cart_id: c.id });
        return { data: { ...base, redirect_url: c.checkoutUrl } };
      }
      case 'amazon_pay': {
        const creds = cfg.values as unknown as AmazonPayCredentials;
        const returnUrl = `${ctx.apiBase.replace(/\/$/, '')}/v2/commerce/checkout/amazon-pay/return/?order_id=${encodeURIComponent(order.id)}&token=${encodeURIComponent(token)}`;
        const payload = amazonButtonPayload(creds, providerInput, returnUrl);
        return {
          data: {
            ...base,
            redirect_url: null,
            amazon_pay: { merchant_id: creds.merchant_id, public_key_id: creds.public_key_id, payload, signature: signButtonPayload(payload, creds.private_key), sandbox: testMode },
          },
        };
      }
    }
  } catch (e) {
    if (e instanceof ProviderError) {
      ctx.log?.warn({ provider: e.provider, detail: redact(e.detail), order_id: order.id }, 'commerce checkout failed');
      await transitionOrder(order.id, 'failed', 'system', {}, { reason: 'provider_error' });
      throw providerError(e);
    }
    throw e;
  }
  throw notEnabled(input.provider);
}

async function orderForToken(organizationId: string, id: unknown, token: unknown) {
  if (typeof id !== 'string' || !/^[a-z0-9]{10,40}$/i.test(id)) throw ApiError.notFound('Order');
  const order = await prisma.order.findFirst({ where: { id, organizationId } });
  if (!order || !tokenMatches(order, token)) throw ApiError.notFound('Order');
  return order;
}

export async function orderStatus(organizationId: string, id: string, token: unknown) {
  const order = await orderForToken(organizationId, id, token);
  return { data: { status: order.status, test_mode: order.testMode } };
}

const captureSchema = z.object({ order_id: z.string().min(1).max(40), token: z.string().min(1).max(200) });

/** PayPal: capture the approved order on the server (called by the site after onApprove). Idempotent. */
export async function capturePayPal(organizationId: string, body: unknown, log?: Logger) {
  const parsed = captureSchema.safeParse(body ?? {});
  if (!parsed.success) throw validation(parsed.error);
  const order = await orderForToken(organizationId, parsed.data.order_id, parsed.data.token);
  if (order.provider !== 'paypal' || !order.providerRef) throw ApiError.badRequest('This order is not a PayPal order.');
  if (order.status === 'paid' || order.status === 'refunded') return { data: { status: order.status, test_mode: order.testMode } };
  const cfg = await providerConfig(organizationId, 'paypal');
  if (!cfg || !cfg.enabled || blockedReason(cfg)) throw notEnabled('paypal');
  try {
    const c = await capturePayPalOrder(cfg.values as unknown as PayPalCredentials, cfg.mode, order.providerRef, `loomwork-capture-${order.id}`);
    if (c.status === 'COMPLETED' && (c.captureStatus === 'COMPLETED' || c.captureStatus === null)) {
      if (c.amount !== null && (c.amount !== order.total || c.currency !== order.currency)) {
        log?.warn({ order_id: order.id }, 'paypal capture amount differs from the order');
      }
      await transitionOrder(order.id, 'paid', 'provider:paypal', { providerData: { capture_id: c.captureId }, email: c.email, name: c.name, shippingAddress: c.address }, { via: 'capture' });
    } else if (c.captureStatus === 'DECLINED' || c.captureStatus === 'FAILED') {
      await transitionOrder(order.id, 'failed', 'provider:paypal', { providerData: { capture_id: c.captureId } }, { via: 'capture' });
    } else if (c.captureId) {
      await mergeProviderData(order, { capture_id: c.captureId });
    }
  } catch (e) {
    if (e instanceof ProviderError) {
      log?.warn({ provider: 'paypal', detail: redact(e.detail), order_id: order.id }, 'paypal capture failed');
      throw providerError(e);
    }
    throw e;
  }
  const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  return { data: { status: fresh.status, test_mode: fresh.testMode } };
}

/**
 * Amazon Pay: the shopper returns here from Amazon (checkoutResultReturnUrl) with amazonCheckoutSessionId.
 * Complete the checkout session on the server and send the shopper to the site's success (or cancel) page.
 */
export async function amazonPayReturn(query: Record<string, unknown>, log?: Logger): Promise<string> {
  const id = typeof query.order_id === 'string' ? query.order_id : '';
  const order = id ? await prisma.order.findUnique({ where: { id } }) : null;
  if (!order || order.provider !== 'amazon_pay' || !tokenMatches(order, query.token)) throw ApiError.notFound('Order');
  const token = String(query.token);
  const success = fillUrl(order.successUrl ?? '/', order.id, token);
  const cancel = fillUrl(order.cancelUrl ?? order.successUrl ?? '/', order.id, token);
  if (order.status === 'paid') return success;
  const sessionId = typeof query.amazonCheckoutSessionId === 'string' ? query.amazonCheckoutSessionId : '';
  if (!sessionId) return cancel;
  const cfg = await providerConfig(order.organizationId, 'amazon_pay');
  if (!cfg || !cfg.enabled || blockedReason(cfg)) return cancel;
  try {
    const c = await completeAmazonCheckout(cfg.values as unknown as AmazonPayCredentials, cfg.mode, sessionId, order.total, order.currency);
    const providerData = { checkout_session_id: sessionId, charge_id: c.chargeId, charge_permission_id: c.chargePermissionId };
    if (c.state === 'Completed') {
      await transitionOrder(order.id, 'paid', 'provider:amazon_pay', { providerRef: sessionId, providerData, email: c.email, name: c.name, shippingAddress: c.address }, { via: 'complete' });
      return success;
    }
    await prisma.order.update({ where: { id: order.id }, data: { providerRef: sessionId } });
    await mergeProviderData(order, providerData);
    if (c.state === 'Canceled') {
      await transitionOrder(order.id, 'canceled', 'provider:amazon_pay', {}, { via: 'complete' });
      return cancel;
    }
    return success;
  } catch (e) {
    if (e instanceof ProviderError) {
      log?.warn({ provider: 'amazon_pay', detail: redact(e.detail), order_id: order.id }, 'amazon pay completion failed');
      await transitionOrder(order.id, 'failed', 'provider:amazon_pay', {}, { via: 'complete' });
      return cancel;
    }
    throw e;
  }
}

export type { ProviderConfig, Provider };
