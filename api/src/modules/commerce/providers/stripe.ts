/**
 * Stripe Checkout Sessions (spec 057). Test or live follows the secret key (sk_test_ / sk_live_, or restricted
 * rk_ keys); the base URL is the same for both. Webhooks: `Stripe-Signature` (t=…,v1=…), HMAC-SHA256 of
 * `{t}.{raw body}` with the endpoint's signing secret (whsec_…), with a timestamp tolerance.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { call, describe, ProviderError, type CheckoutInput, type FetchFn, type Mode } from './http.js';

export const STRIPE_API = 'https://api.stripe.com';
export const STRIPE_TOLERANCE_SECONDS = 300;

export interface StripeCredentials {
  secret_key: string;
  webhook_secret?: string | undefined;
}

export function stripeKeyMode(secretKey: string): Mode | null {
  if (/^(sk|rk)_test_/.test(secretKey)) return 'test';
  if (/^(sk|rk)_live_/.test(secretKey)) return 'live';
  return null;
}

/** Nested objects to Stripe's form encoding: line_items[0][price_data][currency]=usd. */
export function formEncode(value: Record<string, unknown>): string {
  const params = new URLSearchParams();
  const walk = (prefix: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(`${prefix}[${i}]`, x));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(prefix ? `${prefix}[${k}]` : k, x);
    else params.append(prefix, String(v));
  };
  walk('', value);
  return params.toString();
}

const STRIPE_LOCALES = new Set(['auto', 'bg', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'es', 'es-419', 'et', 'fi', 'fil', 'fr', 'fr-CA', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'mt', 'nb', 'nl', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sk', 'sl', 'sv', 'th', 'tr', 'vi', 'zh', 'zh-HK', 'zh-TW']);

export function stripeSessionBody(input: CheckoutInput): Record<string, unknown> {
  return {
    mode: 'payment',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.orderId,
    metadata: { loomwork_order_id: input.orderId },
    payment_intent_data: { metadata: { loomwork_order_id: input.orderId } },
    ...(input.email && { customer_email: input.email }),
    ...(input.locale && STRIPE_LOCALES.has(input.locale) && { locale: input.locale }),
    line_items: input.lines.map((l) => ({
      quantity: l.quantity,
      price_data: {
        currency: input.currency.toLowerCase(),
        unit_amount: l.unit_price,
        product_data: {
          name: l.variant_title && l.variant_title !== l.title ? `${l.title} (${l.variant_title})` : l.title,
          metadata: { sku: l.sku },
          ...(l.image && /^https:\/\//.test(l.image) && { images: [l.image] }),
        },
      },
    })),
  };
}

const stripeError = (b: Record<string, unknown>) => (b.error as { message?: string; code?: string } | undefined)?.message ?? (b.error as { code?: string } | undefined)?.code;

export async function createStripeSession(
  creds: StripeCredentials,
  input: CheckoutInput,
  opts: { fetch?: FetchFn | undefined } = {}
): Promise<{ id: string; url: string }> {
  const r = await call<{ id?: string; url?: string }>(
    'stripe',
    `${STRIPE_API}/v1/checkout/sessions`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${creds.secret_key}`,
        'content-type': 'application/x-www-form-urlencoded',
        'idempotency-key': `loomwork-order-${input.orderId}`,
        'stripe-version': '2024-06-20',
      },
      body: formEncode(stripeSessionBody(input)),
    },
    opts
  );
  if (!r.ok || !r.body?.id || !r.body.url) throw new ProviderError('stripe', describe(r, stripeError), r.status);
  return { id: r.body.id, url: r.body.url };
}

/** A harmless authenticated call: list one checkout session. */
export async function testStripe(creds: StripeCredentials, opts: { fetch?: FetchFn | undefined } = {}): Promise<string> {
  const r = await call('stripe', `${STRIPE_API}/v1/checkout/sessions?limit=1`, { headers: { authorization: `Bearer ${creds.secret_key}` } }, opts);
  if (!r.ok) throw new ProviderError('stripe', describe(r, stripeError), r.status);
  return `Connected to Stripe (${stripeKeyMode(creds.secret_key) ?? 'unknown'} mode).`;
}

/** Verify a `Stripe-Signature` header against the raw body. */
export function verifyStripeSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = STRIPE_TOLERANCE_SECONDS
): boolean {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2).map((x) => x?.trim());
    if (k === 't' && v && /^\d+$/.test(v)) timestamp = Number(v);
    if (k === 'v1' && v) signatures.push(v);
  }
  if (timestamp === null || !signatures.length) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex'));
  return signatures.some((s) => {
    const given = Buffer.from(s);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** For tests and docs: a valid header for a body. */
export function signStripePayload(rawBody: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
}

export type OrderOutcome = 'paid' | 'failed' | 'canceled' | 'refunded';

export interface StripeEventResult {
  eventId: string;
  type: string;
  orderId: string | null;
  sessionId: string | null;
  paymentIntent: string | null;
  outcome: OrderOutcome | null;
  customer?: { email: string | null; name: string | null; address: unknown } | undefined;
  amountTotal?: number | undefined;
}

/** The order change a Stripe event means (null outcome: nothing to do). */
export function interpretStripeEvent(event: Record<string, unknown>): StripeEventResult {
  const type = String(event.type ?? '');
  const obj: Record<string, unknown> = (event.data as { object?: Record<string, unknown> } | undefined)?.object ?? {};
  const meta = (obj.metadata ?? {}) as Record<string, unknown>;
  const base: StripeEventResult = {
    eventId: String(event.id ?? ''),
    type,
    orderId: (typeof meta.loomwork_order_id === 'string' && meta.loomwork_order_id) || (typeof obj.client_reference_id === 'string' ? obj.client_reference_id : null),
    sessionId: type.startsWith('checkout.session.') && typeof obj.id === 'string' ? obj.id : null,
    paymentIntent: typeof obj.payment_intent === 'string' ? obj.payment_intent : null,
    outcome: null,
  };
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the compiler needs it; the rule misjudges this expression
  const details = (obj.customer_details ?? null) as { email?: string; name?: string; address?: unknown } | null;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the compiler needs it; the rule misjudges this expression
  const shipping = (obj.shipping_details ?? (obj.collected_information as { shipping_details?: unknown } | undefined)?.shipping_details ?? null) as { address?: unknown; name?: string } | null;
  const customer = { email: details?.email ?? null, name: shipping?.name ?? details?.name ?? null, address: shipping?.address ?? null };
  switch (type) {
    case 'checkout.session.completed':
      return { ...base, outcome: obj.payment_status === 'paid' || obj.payment_status === 'no_payment_required' ? 'paid' : null, customer, ...(typeof obj.amount_total === 'number' && { amountTotal: obj.amount_total }) };
    case 'checkout.session.async_payment_succeeded':
      return { ...base, outcome: 'paid', customer };
    case 'checkout.session.async_payment_failed':
      return { ...base, outcome: 'failed' };
    case 'checkout.session.expired':
      return { ...base, outcome: 'canceled' };
    case 'charge.refunded':
      return { ...base, orderId: base.orderId, outcome: obj.refunded === true ? 'refunded' : null };
    default:
      return base;
  }
}
