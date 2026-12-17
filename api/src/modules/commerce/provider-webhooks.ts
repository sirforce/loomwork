/**
 * Provider webhooks (spec 057): POST /v2/commerce/webhooks/:provider/:environmentRef. No API key: each request is
 * verified with the environment's provider secret (Stripe signature, PayPal verify-webhook-signature, Amazon SNS
 * signature, Shopify HMAC), handled once per provider event id, and moves the matching order.
 */
import type { Order } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { blockedReason, isTestOnly, providerConfig, providerFromSlug, type ProviderConfig } from './credentials.js';
import { addOrderEvent, createOrder, mergeProviderData, transitionOrder, type OrderStatus } from './orders.js';
import { redact, type FetchFn, type Provider } from './providers/http.js';
import { interpretStripeEvent, verifyStripeSignature, type StripeCredentials } from './providers/stripe.js';
import { interpretPayPalEvent, verifyPayPalWebhook, type PayPalCredentials } from './providers/paypal.js';
import { amazonOutcome, getAmazonObject, parseAmazonIpn, verifySnsMessage, type AmazonPayCredentials } from './providers/amazon-pay.js';
import { parseShopifyOrder, verifyShopifyHmac, type ShopifyCredentials } from './providers/shopify.js';
import type { Logger } from './checkout.js';

export interface WebhookRequest {
  provider: string;
  environmentRef: string;
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface WebhookResult {
  status: number;
  body: { received: boolean; duplicate?: boolean; ignored?: string };
}

export interface WebhookDeps {
  log?: Logger | undefined;
  fetchCert?: ((url: string) => Promise<string>) | undefined;
  fetch?: FetchFn | undefined;
}

const invalid = () => new ApiError({ status: 400, code: 'INVALID_SIGNATURE', message: 'The webhook signature could not be verified.' });
const header = (h: WebhookRequest['headers'], name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};

async function organizationFor(ref: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(ref)) return null;
  return prisma.organization.findFirst({ where: { OR: [{ id: ref }, { externalId: ref }] }, select: { id: true } });
}

/** Record the event id; false when it was already handled. */
async function firstTime(organizationId: string, provider: Provider, eventId: string, type: string, orderId: string | null) {
  try {
    await prisma.commerceWebhookEvent.create({ data: { organizationId, provider, eventId: eventId.slice(0, 200), type: type.slice(0, 100), orderId } });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
    throw e;
  }
}

async function findOrder(organizationId: string, provider: Provider, by: { id?: string | null; providerRef?: string | null; data?: Array<[string, string | null]> }) {
  if (by.id) {
    const o = await prisma.order.findFirst({ where: { id: by.id, organizationId, provider } });
    if (o) return o;
  }
  if (by.providerRef) {
    const o = await prisma.order.findFirst({ where: { providerRef: by.providerRef, organizationId, provider } });
    if (o) return o;
  }
  for (const [path, value] of by.data ?? []) {
    if (!value) continue;
    const o = await prisma.order.findFirst({ where: { organizationId, provider, providerData: { path: [path], equals: value } } });
    if (o) return o;
  }
  return null;
}

const actorFor = (provider: Provider) => `provider:${provider}`;

async function apply(order: Order | null, to: OrderStatus | null, provider: Provider, extra: Parameters<typeof transitionOrder>[3], data: Record<string, unknown>) {
  if (!order || !to) return;
  const moved = await transitionOrder(order.id, to, actorFor(provider), extra, data);
  if (!moved && order.status !== to) await addOrderEvent(order.id, 'webhook_ignored', actorFor(provider), { ...data, to, from: order.status });
}

export async function handleProviderWebhook(req: WebhookRequest, deps: WebhookDeps = {}): Promise<WebhookResult> {
  const provider = providerFromSlug(req.provider);
  if (!provider) throw ApiError.notFound('Webhook endpoint');
  const org = await organizationFor(req.environmentRef);
  if (!org) throw ApiError.notFound('Webhook endpoint');
  const cfg = await providerConfig(org.id, provider);
  if (!cfg) throw ApiError.notFound('Webhook endpoint');
  if (blockedReason(cfg) === 'not configured') throw invalid();
  // Signatures are checked even when the provider is disabled, but a test-only installation never acts on live config
  const testOnlyBlocked = isTestOnly() && !!blockedReason(cfg);

  switch (provider) {
    case 'stripe':
      return stripe(org.id, cfg, req, testOnlyBlocked);
    case 'paypal':
      return paypal(org.id, cfg, req, testOnlyBlocked, deps);
    case 'shopify':
      return shopify(org.id, cfg, req, testOnlyBlocked);
    case 'amazon_pay':
      return amazon(org.id, cfg, req, testOnlyBlocked, deps);
  }
}

const parse = (raw: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(raw) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw ApiError.badRequest('The body is not a JSON object');
};

async function stripe(orgId: string, cfg: ProviderConfig, req: WebhookRequest, blocked: boolean): Promise<WebhookResult> {
  const creds = cfg.values as unknown as StripeCredentials;
  if (!verifyStripeSignature(req.rawBody, header(req.headers, 'stripe-signature'), creds.webhook_secret ?? '')) throw invalid();
  const event = parse(req.rawBody);
  if (blocked || (isTestOnly() && event.livemode === true)) return { status: 200, body: { received: true, ignored: 'test_only' } };
  const e = interpretStripeEvent(event);
  if (!e.eventId) throw ApiError.badRequest('No event id');
  const order = await findOrder(orgId, 'stripe', { id: e.orderId, providerRef: e.sessionId, data: [['payment_intent', e.paymentIntent]] });
  if (!(await firstTime(orgId, 'stripe', e.eventId, e.type, order?.id ?? null))) return { status: 200, body: { received: true, duplicate: true } };
  if (!order) return { status: 200, body: { received: true, ignored: 'no_order' } };
  if (e.paymentIntent && !(order.providerData as Record<string, unknown>)?.payment_intent) await mergeProviderData(order, { payment_intent: e.paymentIntent });
  await apply(order, e.outcome, 'stripe', {
    ...(e.sessionId && { providerRef: e.sessionId }),
    ...(e.paymentIntent && { providerData: { payment_intent: e.paymentIntent } }),
    ...(e.customer && { email: e.customer.email, name: e.customer.name, shippingAddress: e.customer.address }),
  }, { event: e.type, event_id: e.eventId });
  return { status: 200, body: { received: true } };
}

async function paypal(orgId: string, cfg: ProviderConfig, req: WebhookRequest, blocked: boolean, deps: WebhookDeps): Promise<WebhookResult> {
  const ok = await verifyPayPalWebhook(cfg.values as unknown as PayPalCredentials, cfg.mode, req.headers, req.rawBody, { fetch: deps.fetch }).catch(() => false);
  if (!ok) throw invalid();
  const event = parse(req.rawBody);
  if (blocked) return { status: 200, body: { received: true, ignored: 'test_only' } };
  const e = interpretPayPalEvent(event);
  if (!e.eventId) throw ApiError.badRequest('No event id');
  const order = await findOrder(orgId, 'paypal', { id: e.orderId, providerRef: e.paypalOrderId, data: [['capture_id', e.captureId]] });
  if (!(await firstTime(orgId, 'paypal', e.eventId, e.type, order?.id ?? null))) return { status: 200, body: { received: true, duplicate: true } };
  if (!order) return { status: 200, body: { received: true, ignored: 'no_order' } };
  await apply(order, e.outcome, 'paypal', e.captureId && e.outcome !== 'refunded' ? { providerData: { capture_id: e.captureId } } : {}, { event: e.type, event_id: e.eventId });
  return { status: 200, body: { received: true } };
}

async function shopify(orgId: string, cfg: ProviderConfig, req: WebhookRequest, blocked: boolean): Promise<WebhookResult> {
  const creds = cfg.values as unknown as ShopifyCredentials;
  if (!verifyShopifyHmac(req.rawBody, header(req.headers, 'x-shopify-hmac-sha256'), creds.webhook_secret ?? '')) throw invalid();
  const topic = header(req.headers, 'x-shopify-topic') ?? '';
  const eventId = header(req.headers, 'x-shopify-event-id') ?? header(req.headers, 'x-shopify-webhook-id');
  if (!eventId) throw ApiError.badRequest('No X-Shopify-Webhook-Id');
  const payload = parse(req.rawBody);
  if (!topic.startsWith('orders/')) {
    await firstTime(orgId, 'shopify', eventId, topic, null);
    return { status: 200, body: { received: true, ignored: 'topic' } };
  }
  const o = parseShopifyOrder(payload);
  if (!o) throw ApiError.badRequest('Not a Shopify order');
  // A test-only installation never records real Shopify orders
  if (blocked || (isTestOnly() && !o.test)) return { status: 200, body: { received: true, ignored: 'test_only' } };
  let order = await findOrder(orgId, 'shopify', { id: o.loomworkOrderId, providerRef: o.shopifyOrderId });
  if (!(await firstTime(orgId, 'shopify', eventId, topic, order?.id ?? null))) return { status: 200, body: { received: true, duplicate: true } };
  const details = { providerRef: o.shopifyOrderId, email: o.email, name: o.name, shippingAddress: o.address, amounts: { subtotal: o.subtotal, tax: o.tax, shipping: o.shipping, total: o.total } };
  if (!order) {
    // An order placed on Shopify that Loomwork didn't start (or whose attribute was lost): record it
    order = (
      await createOrder(orgId, {
        provider: 'shopify',
        providerRef: o.shopifyOrderId,
        currency: o.currency,
        subtotal: o.subtotal,
        tax: o.tax,
        shipping: o.shipping,
        total: o.total,
        lines: o.lines.map((l) => ({ ...l, product_slug: null })),
        testMode: o.test || cfg.mode === 'test',
        email: o.email,
        name: o.name,
        shippingAddress: o.address,
      }, actorFor('shopify'))
    ).order;
  } else if (order.providerRef !== o.shopifyOrderId) {
    order = await prisma.order.update({ where: { id: order.id }, data: { providerRef: o.shopifyOrderId } });
  }
  if (o.outcome === 'pending') return { status: 200, body: { received: true } };
  // A refund of an order Loomwork never saw paid goes through paid first
  if (o.outcome === 'refunded' && order.status === 'pending') {
    await apply(order, 'paid', 'shopify', details, { topic, event_id: eventId });
    order = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  }
  await apply(order, o.outcome, 'shopify', details, { topic, event_id: eventId });
  return { status: 200, body: { received: true } };
}

async function amazon(orgId: string, cfg: ProviderConfig, req: WebhookRequest, blocked: boolean, deps: WebhookDeps): Promise<WebhookResult> {
  const message = parse(req.rawBody);
  if (!(await verifySnsMessage(message, { fetchCert: deps.fetchCert, fetch: deps.fetch }))) throw invalid();
  const creds = cfg.values as unknown as AmazonPayCredentials;
  if (message.Type !== 'Notification') {
    // Amazon Pay manages IPN subscriptions itself; other SNS message types are acknowledged and ignored
    return { status: 200, body: { received: true, ignored: 'message_type' } };
  }
  const ipn = parseAmazonIpn(message);
  if (!ipn) return { status: 200, body: { received: true, ignored: 'message' } };
  if (ipn.merchantId && ipn.merchantId !== creds.merchant_id) throw invalid();
  if (blocked) return { status: 200, body: { received: true, ignored: 'test_only' } };
  const eventId = String(message.MessageId ?? ipn.notificationId ?? '');
  if (!eventId) throw ApiError.badRequest('No message id');
  if (ipn.objectType !== 'CHARGE' && ipn.objectType !== 'REFUND') {
    await firstTime(orgId, 'amazon_pay', eventId, ipn.objectType, null);
    return { status: 200, body: { received: true, ignored: 'object_type' } };
  }
  let object: Record<string, unknown>;
  try {
    object = await getAmazonObject(creds, cfg.mode, ipn.objectType === 'CHARGE' ? 'charges' : 'refunds', ipn.objectId, { fetch: deps.fetch });
  } catch (e) {
    deps.log?.warn({ provider: 'amazon_pay', detail: redact(String((e as { detail?: string }).detail ?? e)) }, 'amazon pay ipn lookup failed');
    // Let Amazon retry
    return { status: 503, body: { received: false } };
  }
  const state = String((object.statusDetails as { state?: string } | undefined)?.state ?? '');
  const chargeId = ipn.objectType === 'CHARGE' ? ipn.objectId : typeof object.chargeId === 'string' ? object.chargeId : null;
  const permission = ipn.chargePermissionId ?? (typeof object.chargePermissionId === 'string' ? object.chargePermissionId : null);
  const order = await findOrder(orgId, 'amazon_pay', { data: [['charge_id', chargeId], ['charge_permission_id', permission]] });
  if (!(await firstTime(orgId, 'amazon_pay', eventId, `${ipn.objectType}:${state}`, order?.id ?? null))) return { status: 200, body: { received: true, duplicate: true } };
  if (!order) return { status: 200, body: { received: true, ignored: 'no_order' } };
  await apply(order, amazonOutcome(ipn.objectType, state), 'amazon_pay', chargeId ? { providerData: { charge_id: chargeId } } : {}, { object: ipn.objectType, state, event_id: eventId });
  return { status: 200, body: { received: true } };
}
