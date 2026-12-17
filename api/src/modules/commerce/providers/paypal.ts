/**
 * PayPal Orders v2 (spec 057): OAuth client credentials, create an order (intent CAPTURE) for the JS buttons,
 * capture it on the server, and verify webhooks with PayPal's verify-webhook-signature API.
 */
import { call, describe, ProviderError, type CheckoutInput, type FetchFn, type Mode } from './http.js';
import { toDecimalString, fromDecimalString } from '../money.js';

export const PAYPAL_API: Record<Mode, string> = {
  test: 'https://api-m.sandbox.paypal.com',
  live: 'https://api-m.paypal.com',
};

export interface PayPalCredentials {
  client_id: string;
  client_secret: string;
  webhook_id?: string | undefined;
}

type Opts = { fetch?: FetchFn | undefined };

const paypalError = (b: Record<string, unknown>) =>
  (b.details as Array<{ issue?: string }> | undefined)?.[0]?.issue ?? b.name ?? b.error ?? b.message;

export async function paypalToken(creds: PayPalCredentials, mode: Mode, opts: Opts = {}): Promise<string> {
  const r = await call<{ access_token?: string }>(
    'paypal',
    `${PAYPAL_API[mode]}/v1/oauth2/token`,
    {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${creds.client_id}:${creds.client_secret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    },
    opts
  );
  if (!r.ok || !r.body?.access_token) throw new ProviderError('paypal', describe(r, paypalError), r.status);
  return r.body.access_token;
}

export function paypalOrderBody(input: CheckoutInput): Record<string, unknown> {
  const money = (minor: number) => ({ currency_code: input.currency, value: toDecimalString(minor, input.currency) });
  return {
    intent: 'CAPTURE',
    purchase_units: [
      {
        reference_id: input.orderId,
        custom_id: input.orderId,
        invoice_id: input.orderId,
        amount: { ...money(input.subtotal), breakdown: { item_total: money(input.subtotal) } },
        items: input.lines.map((l) => ({
          name: (l.variant_title && l.variant_title !== l.title ? `${l.title} (${l.variant_title})` : l.title).slice(0, 127),
          sku: l.sku.slice(0, 127),
          quantity: String(l.quantity),
          unit_amount: money(l.unit_price),
        })),
      },
    ],
    payment_source: {
      paypal: {
        experience_context: {
          return_url: input.successUrl,
          cancel_url: input.cancelUrl,
          user_action: 'PAY_NOW',
          ...(input.storeName && { brand_name: input.storeName.slice(0, 127) }),
          ...(input.locale && /^[a-z]{2}-[A-Z]{2}$/.test(input.locale) && { locale: input.locale }),
        },
        ...(input.email && { email_address: input.email }),
      },
    },
  };
}

export async function createPayPalOrder(creds: PayPalCredentials, mode: Mode, input: CheckoutInput, opts: Opts = {}): Promise<{ id: string }> {
  const token = await paypalToken(creds, mode, opts);
  const r = await call<{ id?: string }>(
    'paypal',
    `${PAYPAL_API[mode]}/v2/checkout/orders`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'paypal-request-id': `loomwork-order-${input.orderId}` },
      body: JSON.stringify(paypalOrderBody(input)),
    },
    opts
  );
  if (!r.ok || !r.body?.id) throw new ProviderError('paypal', describe(r, paypalError), r.status);
  return { id: r.body.id };
}

export interface PayPalCapture {
  status: string; // COMPLETED, …
  captureId: string | null;
  captureStatus: string | null;
  amount: number | null;
  currency: string | null;
  email: string | null;
  name: string | null;
  address: unknown;
}

export async function capturePayPalOrder(creds: PayPalCredentials, mode: Mode, paypalOrderId: string, requestId: string, opts: Opts = {}): Promise<PayPalCapture> {
  if (!/^[A-Z0-9-]{1,64}$/i.test(paypalOrderId)) throw new ProviderError('paypal', 'bad PayPal order id');
  const token = await paypalToken(creds, mode, opts);
  const r = await call<Record<string, unknown>>(
    'paypal',
    `${PAYPAL_API[mode]}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'paypal-request-id': requestId, prefer: 'return=representation' },
      body: '{}',
    },
    opts
  );
  // Already captured (a retried capture) is reported by PayPal as 422 ORDER_ALREADY_CAPTURED
  if (!r.ok) throw new ProviderError('paypal', describe(r, paypalError), r.status);
  const b = r.body ?? {};
  const unit = (b.purchase_units as Array<Record<string, unknown>> | undefined)?.[0] ?? {};
  const capture = ((unit.payments as { captures?: Array<Record<string, unknown>> } | undefined)?.captures ?? [])[0];
  const amount = capture?.amount as { value?: string; currency_code?: string } | undefined;
  const payer = (b.payer ?? {}) as { email_address?: string; name?: { given_name?: string; surname?: string } };
  const shipping = (unit.shipping ?? {}) as { name?: { full_name?: string }; address?: unknown };
  return {
    status: String(b.status ?? ''),
    captureId: typeof capture?.id === 'string' ? capture.id : null,
    captureStatus: typeof capture?.status === 'string' ? capture.status : null,
    amount: amount?.value && amount.currency_code ? fromDecimalString(amount.value, amount.currency_code) : null,
    currency: amount?.currency_code ?? null,
    email: payer.email_address ?? null,
    name: shipping.name?.full_name ?? ([payer.name?.given_name, payer.name?.surname].filter(Boolean).join(' ') || null),
    address: shipping.address ?? null,
  };
}

export async function testPayPal(creds: PayPalCredentials, mode: Mode, opts: Opts = {}): Promise<string> {
  await paypalToken(creds, mode, opts);
  return `Connected to PayPal (${mode === 'test' ? 'sandbox' : 'live'}).`;
}

const HEADER_NAMES = {
  auth_algo: 'paypal-auth-algo',
  cert_url: 'paypal-cert-url',
  transmission_id: 'paypal-transmission-id',
  transmission_sig: 'paypal-transmission-sig',
  transmission_time: 'paypal-transmission-time',
} as const;

/**
 * Ask PayPal whether a webhook is genuine (POST /v1/notifications/verify-webhook-signature). The raw event is
 * spliced into the request unchanged, so re-serialising can't break the signature.
 */
export async function verifyPayPalWebhook(
  creds: PayPalCredentials,
  mode: Mode,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string,
  opts: Opts = {}
): Promise<boolean> {
  if (!creds.webhook_id) return false;
  const fields: Record<string, string> = {};
  for (const [k, h] of Object.entries(HEADER_NAMES)) {
    const v = headers[h];
    const s = Array.isArray(v) ? v[0] : v;
    if (!s) return false;
    fields[k] = s;
  }
  try {
    JSON.parse(rawBody);
  } catch {
    return false;
  }
  const token = await paypalToken(creds, mode, opts);
  const head = JSON.stringify({ ...fields, webhook_id: creds.webhook_id });
  const body = `${head.slice(0, -1)},"webhook_event":${rawBody}}`;
  const r = await call<{ verification_status?: string }>(
    'paypal',
    `${PAYPAL_API[mode]}/v1/notifications/verify-webhook-signature`,
    { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body },
    opts
  );
  return r.ok && r.body?.verification_status === 'SUCCESS';
}

export interface PayPalEventResult {
  eventId: string;
  type: string;
  orderId: string | null;
  paypalOrderId: string | null;
  captureId: string | null;
  outcome: 'paid' | 'failed' | 'canceled' | 'refunded' | null;
}

export function interpretPayPalEvent(event: Record<string, unknown>): PayPalEventResult {
  const type = String(event.event_type ?? '');
  const res = (event.resource ?? {}) as Record<string, unknown>;
  const related = ((res.supplementary_data as { related_ids?: { order_id?: string } } | undefined)?.related_ids ?? {}) as { order_id?: string };
  const upCapture = ((res.links as Array<{ rel?: string; href?: string }> | undefined) ?? []).find((l) => l.rel === 'up')?.href;
  const base: PayPalEventResult = {
    eventId: String(event.id ?? ''),
    type,
    orderId: typeof res.custom_id === 'string' ? res.custom_id : null,
    paypalOrderId: related.order_id ?? (type.startsWith('CHECKOUT.ORDER') && typeof res.id === 'string' ? res.id : null),
    captureId: type.startsWith('PAYMENT.CAPTURE') && typeof res.id === 'string' ? res.id : null,
    outcome: null,
  };
  switch (type) {
    case 'PAYMENT.CAPTURE.COMPLETED':
      return { ...base, outcome: 'paid' };
    case 'PAYMENT.CAPTURE.DENIED':
    case 'PAYMENT.CAPTURE.DECLINED':
      return { ...base, outcome: 'failed' };
    case 'PAYMENT.CAPTURE.REFUNDED':
    case 'PAYMENT.CAPTURE.REVERSED': {
      // The resource is the refund; its "up" link is the capture
      const captureId = upCapture?.match(/\/captures\/([^/?#]+)/)?.[1] ?? null;
      return { ...base, captureId, outcome: 'refunded' };
    }
    case 'CHECKOUT.ORDER.VOIDED':
      return { ...base, outcome: 'canceled' };
    default:
      return base;
  }
}
