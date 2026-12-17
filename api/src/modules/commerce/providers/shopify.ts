/**
 * Shopify (spec 057): the Storefront API's `cartCreate` with each line's `shopify_variant_id` and a
 * `loomwork_order_id` cart attribute; the shopper pays on the cart's `checkoutUrl`. Shopify's order webhooks
 * (`X-Shopify-Hmac-Sha256`, base64 HMAC-SHA256 of the raw body with the app's client secret) become the
 * Loomwork order. Shopify has no separate sandbox: use a development store for test mode.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { call, describe, ProviderError, type CheckoutInput, type FetchFn } from './http.js';
import { fromDecimalString } from '../money.js';

export const SHOPIFY_API_VERSION = '2025-01';
export const SHOPIFY_DOMAIN_RE = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export const ORDER_ATTRIBUTE = 'loomwork_order_id';

export interface ShopifyCredentials {
  store_domain: string;
  storefront_access_token: string;
  webhook_secret?: string | undefined;
}

type Opts = { fetch?: FetchFn | undefined };

const endpoint = (creds: ShopifyCredentials) => {
  const domain = creds.store_domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!SHOPIFY_DOMAIN_RE.test(domain)) throw new ProviderError('shopify', 'store domain must be <store>.myshopify.com');
  return `https://${domain}/api/${SHOPIFY_API_VERSION}/graphql.json`;
};

/** "123" or "gid://shopify/ProductVariant/123" -> the gid. */
export function variantGid(id: string): string | null {
  const s = id.trim();
  if (/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return `gid://shopify/ProductVariant/${s}`;
  return null;
}

const CART_CREATE = `mutation cartCreate($input: CartInput!) {
  cartCreate(input: $input) {
    cart { id checkoutUrl }
    userErrors { field message code }
  }
}`;

async function storefront<T>(creds: ShopifyCredentials, query: string, variables: Record<string, unknown>, opts: Opts) {
  return call<{ data?: T; errors?: Array<{ message?: string }> }>(
    'shopify',
    endpoint(creds),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopify-storefront-access-token': creds.storefront_access_token },
      body: JSON.stringify({ query, variables }),
    },
    opts
  );
}

export function shopifyCartInput(input: CheckoutInput): Record<string, unknown> {
  const missing = input.lines.filter((l) => !l.shopify_variant_id || !variantGid(l.shopify_variant_id));
  if (missing.length) throw new ProviderError('shopify', `no Shopify variant for ${missing.map((l) => l.sku).join(', ')}`, null, 'Some items in the cart can\'t be bought with Shopify checkout.');
  return {
    lines: input.lines.map((l) => ({ merchandiseId: variantGid(l.shopify_variant_id!), quantity: l.quantity })),
    attributes: [{ key: ORDER_ATTRIBUTE, value: input.orderId }],
    ...(input.email && { buyerIdentity: { email: input.email } }),
  };
}

export async function createShopifyCart(creds: ShopifyCredentials, input: CheckoutInput, opts: Opts = {}): Promise<{ id: string; checkoutUrl: string }> {
  const variables = { input: shopifyCartInput(input) };
  const r = await storefront<{ cartCreate?: { cart?: { id: string; checkoutUrl: string } | null; userErrors?: Array<{ message?: string }> } }>(creds, CART_CREATE, variables, opts);
  const result = r.body?.data?.cartCreate;
  if (!r.ok || !result?.cart?.checkoutUrl) {
    const detail = result?.userErrors?.[0]?.message ?? r.body?.errors?.[0]?.message;
    throw new ProviderError('shopify', describe(r, () => detail), r.status);
  }
  return { id: result.cart.id, checkoutUrl: result.cart.checkoutUrl };
}

export async function testShopify(creds: ShopifyCredentials, opts: Opts = {}): Promise<string> {
  const r = await storefront<{ shop?: { name?: string } }>(creds, '{ shop { name } }', {}, opts);
  if (!r.ok || !r.body?.data?.shop) throw new ProviderError('shopify', describe(r, () => r.body?.errors?.[0]?.message), r.status);
  return `Connected to Shopify store "${r.body.data.shop.name ?? ''}".`;
}

export function verifyShopifyHmac(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64'));
  const given = Buffer.from(header.trim());
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signShopifyPayload(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64');
}

export interface ShopifyOrder {
  shopifyOrderId: string;
  loomworkOrderId: string | null;
  outcome: 'pending' | 'paid' | 'refunded' | 'canceled';
  test: boolean;
  currency: string;
  subtotal: number;
  tax: number;
  shipping: number;
  total: number;
  email: string | null;
  name: string | null;
  address: unknown;
  lines: Array<{ sku: string; title: string; variant_title: string; quantity: number; unit_price: number; total: number }>;
}

const money = (v: unknown, currency: string) => fromDecimalString(v, currency) ?? 0;

/** A Shopify order webhook payload (orders/create, orders/paid, orders/updated, orders/cancelled). */
export function parseShopifyOrder(o: Record<string, unknown>): ShopifyOrder | null {
  if (o.id === undefined || o.id === null) return null;
  const currency = String(o.currency ?? o.presentment_currency ?? 'USD').toUpperCase();
  const attrs = [...((o.note_attributes as Array<{ name?: string; value?: string }> | undefined) ?? []), ...((o.attributes as Array<{ name?: string; key?: string; value?: string }> | undefined) ?? [])];
  const attr = attrs.find((a) => (a.name ?? (a as { key?: string }).key) === ORDER_ATTRIBUTE);
  const financial = String(o.financial_status ?? '');
  const outcome: ShopifyOrder['outcome'] = o.cancelled_at
    ? 'canceled'
    : financial === 'refunded'
      ? 'refunded'
      : financial === 'paid' || financial === 'partially_refunded'
        ? 'paid'
        : financial === 'voided'
          ? 'canceled'
          : 'pending';
  const customer = (o.customer ?? {}) as { first_name?: string; last_name?: string };
  const shipping = (o.shipping_address ?? null) as Record<string, unknown> | null;
  const shippingTotal = (o.total_shipping_price_set as { shop_money?: { amount?: string } } | undefined)?.shop_money?.amount;
  const lines = ((o.line_items as Array<Record<string, unknown>> | undefined) ?? []).map((l) => {
    const unit = money(l.price, currency);
    const quantity = Number(l.quantity ?? 1);
    return {
      sku: String(l.sku ?? ''),
      title: String(l.title ?? l.name ?? ''),
      variant_title: String(l.variant_title ?? ''),
      quantity,
      unit_price: unit,
      total: unit * quantity,
    };
  });
  return {
    shopifyOrderId: String(o.id),
    loomworkOrderId: attr?.value ?? null,
    outcome,
    test: o.test === true,
    currency,
    subtotal: money(o.subtotal_price ?? o.current_subtotal_price, currency),
    tax: money(o.total_tax ?? o.current_total_tax, currency),
    shipping: shippingTotal ? money(shippingTotal, currency) : 0,
    total: money(o.total_price ?? o.current_total_price, currency),
    email: typeof o.email === 'string' && o.email ? o.email : typeof o.contact_email === 'string' ? o.contact_email : null,
    name: (shipping && typeof shipping.name === 'string' ? shipping.name : [customer.first_name, customer.last_name].filter(Boolean).join(' ')) || null,
    address: shipping,
    lines,
  };
}
