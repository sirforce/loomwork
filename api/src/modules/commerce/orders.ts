/**
 * Orders (spec 057): creation, the state machine (pending -> paid | failed | canceled; failed -> paid | canceled;
 * paid -> refunded), the timeline, stock decrements on paid, `order.*` webhooks, and the Admin views.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Order, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import type { WebhookEventString } from '../webhooks/webhooks.types.js';
import { csvCell } from '../forms/csv.js';
import { PRODUCTS_KEY } from './catalog-template.js';

/** An order copied in from another environment by a restore (spec 064 §7.3). */
export const isImportedOrder = (order: { providerData?: unknown }): boolean => {
  const d = order.providerData;
  return typeof d === 'object' && d !== null && !Array.isArray(d) && (d as Record<string, unknown>).imported === true;
};

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'canceled' | 'refunded';
export const ORDER_STATUSES: OrderStatus[] = ['pending', 'paid', 'failed', 'canceled', 'refunded'];
export const FULFILLMENT_STATUSES = ['unfulfilled', 'fulfilled', 'returned'] as const;

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['paid', 'failed', 'canceled'],
  failed: ['paid', 'canceled'],
  paid: ['refunded'],
  canceled: [],
  refunded: [],
};

export const canTransition = (from: string, to: OrderStatus) => (TRANSITIONS[from as OrderStatus] ?? []).includes(to);

export interface OrderLine {
  sku: string;
  title: string;
  variant_title: string;
  product_slug: string | null;
  quantity: number;
  unit_price: number;
  total: number;
  tracked?: boolean;
}

export const newOrderToken = () => randomBytes(24).toString('base64url');
export const hashOrderToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function tokenMatches(order: Pick<Order, 'tokenHash'>, token: unknown): boolean {
  if (typeof token !== 'string' || !token || token.length > 200) return false;
  const a = Buffer.from(hashOrderToken(token));
  const b = Buffer.from(order.tokenHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

// --- Webhooks -------------------------------------------------------------------------------------

const webhooks = new WebhooksService();

/** The order in webhook payloads: no personal data (email, name, address). */
export function orderPayload(order: Order) {
  return {
    id: order.id,
    /** Copied from another environment by a restore (spec 064 §7.3): a record, nothing can act on it */
    imported: isImportedOrder(order),
    status: order.status,
    fulfillment_status: order.fulfillmentStatus,
    provider: order.provider,
    provider_ref: order.providerRef,
    currency: order.currency,
    subtotal: order.subtotal,
    tax: order.tax,
    shipping: order.shipping,
    total: order.total,
    test_mode: order.testMode,
    lines: (order.lines as unknown as OrderLine[]).map((l) => ({ sku: l.sku, title: l.title, variant_title: l.variant_title, quantity: l.quantity, unit_price: l.unit_price, total: l.total })),
    created_at: order.createdAt.toISOString(),
    paid_at: order.paidAt?.toISOString() ?? null,
  };
}

/** Queue an order webhook; never fails the caller and never waits long for the queue. */
export async function emitOrderWebhook(order: Order, event: WebhookEventString): Promise<void> {
  if (isImportedOrder(order)) return;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      webhooks.trigger(order.organizationId, event, { order: orderPayload(order) }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('webhook queue timeout')), 3000);
      }),
    ]);
  } catch {
    // A webhook problem never fails an order change
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const STATUS_EVENTS: Partial<Record<OrderStatus, WebhookEventString>> = {
  paid: 'order.paid',
  failed: 'order.failed',
  canceled: 'order.canceled',
  refunded: 'order.refunded',
};

// --- Creation and transitions ------------------------------------------------------------------------

export interface CreateOrderInput {
  provider: string;
  currency: string;
  subtotal: number;
  lines: OrderLine[];
  testMode: boolean;
  email?: string | null | undefined;
  successUrl?: string | null | undefined;
  cancelUrl?: string | null | undefined;
  providerRef?: string | null | undefined;
  tax?: number;
  shipping?: number;
  total?: number;
  name?: string | null | undefined;
  shippingAddress?: unknown;
  status?: OrderStatus;
}

export async function createOrder(organizationId: string, input: CreateOrderInput, actor = 'shopper') {
  const token = newOrderToken();
  const order = await prisma.order.create({
    data: {
      organizationId,
      tokenHash: hashOrderToken(token),
      provider: input.provider,
      providerRef: input.providerRef ?? null,
      status: 'pending',
      currency: input.currency,
      subtotal: input.subtotal,
      tax: input.tax ?? 0,
      shipping: input.shipping ?? 0,
      total: input.total ?? input.subtotal + (input.tax ?? 0) + (input.shipping ?? 0),
      email: input.email ?? null,
      name: input.name ?? null,
      ...(normalizeAddress(input.shippingAddress, input.name) && { shippingAddress: normalizeAddress(input.shippingAddress, input.name) as unknown as Prisma.InputJsonValue }),
      lines: input.lines as unknown as Prisma.InputJsonValue,
      testMode: input.testMode,
      successUrl: input.successUrl ?? null,
      cancelUrl: input.cancelUrl ?? null,
      events: { create: { type: 'created', actor, data: { provider: input.provider, total: input.total ?? input.subtotal } } },
    },
  });
  await emitOrderWebhook(order, 'order.created');
  return { order, token };
}

export async function addOrderEvent(orderId: string, type: string, actor: string, data: Record<string, unknown> = {}) {
  await prisma.orderEvent.create({ data: { orderId, type, actor, data: data as Prisma.InputJsonValue } });
}

export interface TransitionExtra {
  providerRef?: string | null | undefined;
  providerData?: Record<string, unknown> | undefined;
  email?: string | null | undefined;
  name?: string | null | undefined;
  shippingAddress?: unknown;
  amounts?: { subtotal?: number; tax?: number; shipping?: number; total?: number } | undefined;
}

/**
 * Move an order to a new status when the state machine allows it (otherwise a no-op that returns null).
 * Paying decrements tracked stock. Emits the status's webhook event.
 */
export async function transitionOrder(orderId: string, to: OrderStatus, actor: string, extra: TransitionExtra = {}, data: Record<string, unknown> = {}): Promise<Order | null> {
  const updated = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    if (!locked || !canTransition(locked.status, to)) return null;
    const current = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    // A copy made by a restore from another environment (spec 064 §7.3) is a record, not a transaction
    if (isImportedOrder(current)) return null;
    const order = await tx.order.update({
      where: { id: orderId },
      data: {
        status: to,
        ...(to === 'paid' && { paidAt: new Date() }),
        ...(extra.providerRef && { providerRef: extra.providerRef }),
        ...(extra.providerData && { providerData: { ...((current.providerData ?? {}) as object), ...extra.providerData } as Prisma.InputJsonValue }),
        ...(extra.email && { email: extra.email }),
        ...(extra.name && { name: extra.name }),
        ...(normalizeAddress(extra.shippingAddress, extra.name ?? current.name) && { shippingAddress: normalizeAddress(extra.shippingAddress, extra.name ?? current.name) as unknown as Prisma.InputJsonValue }),
        ...(extra.amounts ?? {}),
      },
    });
    await tx.orderEvent.create({ data: { orderId, type: 'status_changed', actor, data: { from: locked.status, to, ...data } as Prisma.InputJsonValue } });
    if (to === 'paid') await decrementStock(tx, order);
    return order;
  });
  if (updated && STATUS_EVENTS[to]) await emitOrderWebhook(updated, STATUS_EVENTS[to]!);
  return updated;
}

/** Record provider ids without a status change (e.g. a Stripe payment intent seen before payment). */
export async function mergeProviderData(order: Order, data: Record<string, unknown>) {
  await prisma.order.update({ where: { id: order.id }, data: { providerData: { ...((order.providerData ?? {}) as object), ...data } as Prisma.InputJsonValue } });
}

type Tx = Prisma.TransactionClient;

/**
 * Take paid quantities off tracked variants (stock is a number in the variants repeater). Every version of the
 * product (each locale, draft and published) is updated so the next publish doesn't put stock back.
 */
export async function decrementStock(tx: Tx, order: Order): Promise<void> {
  const lines = (order.lines as unknown as OrderLine[]).filter((l) => l.sku && l.quantity > 0);
  if (!lines.length) return;
  const collection = await tx.collection.findUnique({ where: { key_organizationId: { key: PRODUCTS_KEY, organizationId: order.organizationId } } });
  if (!collection) return;
  const want = new Map<string, number>();
  for (const l of lines) want.set(l.sku, (want.get(l.sku) ?? 0) + l.quantity);
  const skus = [...want.keys()];
  // Lock the products that carry these SKUs, then rewrite their versions
  const items = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT ci.id FROM "CollectionItem" ci
    WHERE ci."collectionId" = ${collection.id} AND ci."deletedAt" IS NULL
      AND EXISTS (SELECT 1 FROM "CollectionItemVersion" v,
                    jsonb_array_elements(CASE WHEN jsonb_typeof(v.fields->'variants') = 'array' THEN v.fields->'variants' ELSE '[]'::jsonb END) e
                  WHERE v."collectionItemId" = ci.id AND COALESCE(e->>'sku', e->'fields'->>'sku') = ANY(${skus}))
    ORDER BY ci.id FOR UPDATE OF ci`;
  const changes: Array<{ sku: string; from: number; to: number }> = [];
  for (const { id } of items) {
    const versions = await tx.collectionItemVersion.findMany({ where: { collectionItemId: id } });
    for (const v of versions) {
      const fields = (v.fields ?? {}) as Record<string, unknown>;
      if (!Array.isArray(fields.variants)) continue;
      let changed = false;
      const variants = fields.variants.map((row) => {
        const r = row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
        const target = r && r.fields && typeof r.fields === 'object' ? (r.fields as Record<string, unknown>) : r;
        const sku = typeof target?.sku === 'string' ? target.sku : null;
        const qty = sku ? want.get(sku) : undefined;
        const stock = target ? target.stock : undefined;
        if (!target || !qty || stock === null || stock === undefined || stock === '' || !Number.isFinite(Number(stock))) return row;
        const next = Math.max(0, Math.trunc(Number(stock)) - qty);
        changed = true;
        if (!v.isDraft && !changes.some((c) => c.sku === sku)) changes.push({ sku: sku!, from: Number(stock), to: next });
        const updated = { ...target, stock: next };
        return r !== target ? { ...r, fields: updated } : updated;
      });
      if (changed) await tx.collectionItemVersion.update({ where: { id: v.id }, data: { fields: { ...fields, variants } as Prisma.InputJsonValue } });
    }
  }
  if (changes.length) await tx.orderEvent.create({ data: { orderId: order.id, type: 'stock_decremented', actor: 'system', data: { changes } as Prisma.InputJsonValue } });
}

// --- Admin -----------------------------------------------------------------------------------------

export interface Address {
  name: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
  phone: string | null;
}

/** Any provider's address shape (Stripe, PayPal, Shopify, Amazon Pay) to one shape. */
export function normalizeAddress(raw: unknown, name?: string | null): Address | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  const s = (...keys: string[]) => {
    for (const k of keys) if (typeof a[k] === 'string' && (a[k] as string).trim()) return (a[k] as string).trim();
    return null;
  };
  const out: Address = {
    name: s('name', 'full_name') ?? name ?? null,
    line1: s('line1', 'address_line_1', 'address1', 'addressLine1'),
    line2: s('line2', 'address_line_2', 'address2', 'addressLine2'),
    city: s('city', 'admin_area_2'),
    region: s('region', 'state', 'admin_area_1', 'province_code', 'province', 'stateOrRegion'),
    postal_code: s('postal_code', 'zip', 'postalCode'),
    country: s('country', 'country_code', 'countryCode'),
    phone: s('phone', 'phoneNumber'),
  };
  return Object.entries(out).some(([k, v]) => k !== 'name' && v) ? out : null;
}

export interface FormatContext {
  shopifyDomain?: string | null | undefined;
  amazonRegion?: string | null | undefined;
}

const AMAZON_SELLER_CENTRAL: Record<string, string> = { na: 'sellercentral.amazon.com', eu: 'sellercentral-europe.amazon.com', jp: 'sellercentral-japan.amazon.com' };

/** A link to the order or payment in the provider's dashboard. */
export function providerUrl(order: Pick<Order, 'provider' | 'providerRef' | 'providerData' | 'testMode'>, ctx: FormatContext = {}): string | null {
  const data = (order.providerData ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof data[k] === 'string' && data[k] ? (data[k] as string) : null);
  switch (order.provider) {
    case 'stripe': {
      const base = `https://dashboard.stripe.com/${order.testMode ? 'test/' : ''}`;
      const pi = str('payment_intent');
      return pi ? `${base}payments/${encodeURIComponent(pi)}` : `${base}payments`;
    }
    case 'paypal': {
      const base = order.testMode ? 'https://www.sandbox.paypal.com' : 'https://www.paypal.com';
      const capture = str('capture_id');
      return capture ? `${base}/activity/payment/${encodeURIComponent(capture)}` : `${base}/myaccount/transactions`;
    }
    case 'shopify': {
      if (!ctx.shopifyDomain) return null;
      return order.providerRef && /^\d+$/.test(order.providerRef) ? `https://${ctx.shopifyDomain}/admin/orders/${order.providerRef}` : `https://${ctx.shopifyDomain}/admin/orders`;
    }
    case 'amazon_pay': {
      const host = AMAZON_SELLER_CENTRAL[ctx.amazonRegion ?? 'na'] ?? AMAZON_SELLER_CENTRAL.na;
      const permission = str('charge_permission_id');
      return permission
        ? `https://${host}/external-payments/pmd/payment-details?orderReferenceId=${encodeURIComponent(permission)}`
        : `https://${host}/external-payments/pmd/payment-details`;
    }
    default:
      return null;
  }
}

/** A sentence for a timeline event. */
export function eventMessage(type: string, data: Record<string, unknown>): string | null {
  switch (type) {
    case 'created':
      return `Order created${data.provider ? ` for ${String(data.provider).replace('_', ' ')} checkout` : ''}.`;
    case 'status_changed':
      return `Status changed from ${String(data.from)} to ${String(data.to)}${data.event ? ` (${String(data.event)})` : data.topic ? ` (${String(data.topic)})` : ''}.`;
    case 'fulfillment_changed':
      return `Fulfillment changed from ${String(data.from)} to ${String(data.to)}.`;
    case 'notes_changed':
      return 'Notes updated.';
    case 'stock_decremented':
      return `Stock updated for ${(data.changes as unknown[] | undefined)?.length ?? 0} variant(s).`;
    case 'webhook_ignored':
      return `A provider event asked for ${String(data.to)} but the order is ${String(data.from)}; ignored.`;
    default:
      return null;
  }
}

export function formatOrder(order: Order, ctx: FormatContext = {}) {
  const lines = (Array.isArray(order.lines) ? order.lines : []) as unknown as OrderLine[];
  return {
    id: order.id,
    /** Copied from another environment by a restore (spec 064 §7.3): a record, nothing can act on it */
    imported: isImportedOrder(order),
    status: order.status,
    fulfillment_status: order.fulfillmentStatus,
    provider: order.provider,
    provider_ref: order.providerRef,
    provider_url: providerUrl(order, ctx),
    currency: order.currency,
    subtotal: order.subtotal,
    tax: order.tax,
    shipping: order.shipping,
    total: order.total,
    email: order.email,
    name: order.name,
    shipping_address: normalizeAddress(order.shippingAddress, order.name),
    lines: lines.map((l) => ({ sku: l.sku, title: l.title, variant_title: l.variant_title, quantity: l.quantity, unit_price: l.unit_price, total: l.total })),
    item_count: lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0),
    notes: order.notes,
    test_mode: order.testMode,
    paid_at: order.paidAt?.toISOString() ?? null,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}

const listQuery = z.object({
  status: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]).optional(),
  fulfillment_status: z.enum(FULFILLMENT_STATUSES).optional(),
  provider: z.enum(['stripe', 'paypal', 'shopify', 'amazon_pay']).optional(),
  test_mode: z.enum(['true', 'false']).optional(),
  from: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  to: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).optional(),
  page_size: z.coerce.number().int().min(1).max(100).optional(),
});

function whereFor(organizationId: string, query: unknown): Prisma.OrderWhereInput {
  const r = listQuery.safeParse(query ?? {});
  if (!r.success) {
    const errors: Record<string, string[]> = {};
    for (const i of r.error.issues) (errors[i.path.join('.') || 'query'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const q = r.data;
  const endOfDay = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.999Z`) : new Date(s));
  return {
    organizationId,
    ...(q.status && { status: q.status }),
    ...(q.fulfillment_status && { fulfillmentStatus: q.fulfillment_status }),
    ...(q.provider && { provider: q.provider }),
    ...(q.test_mode && { testMode: q.test_mode === 'true' }),
    ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lte: endOfDay(q.to) }) } }),
    ...(q.q && {
      OR: [
        { id: { contains: q.q } },
        { email: { contains: q.q, mode: 'insensitive' as const } },
        { name: { contains: q.q, mode: 'insensitive' as const } },
        { providerRef: { contains: q.q } },
        // A SKU on any line, as typed or in upper case (JSON containment: lines @> [{"sku": q}])
        ...[...new Set([q.q, q.q.toUpperCase()])].map((sku) => ({ lines: { array_contains: [{ sku }] } })),
      ],
    }),
  };
}

export async function listOrders(organizationId: string, query: Record<string, unknown>, ctx: FormatContext = {}) {
  const where = whereFor(organizationId, query);
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.page_size) || 20));
  const [count, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return {
    data: rows.map((o) => formatOrder(o, ctx)),
    meta: { count, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < count ? page + 1 : null },
  };
}

export async function getOrder(organizationId: string, id: string, ctx: FormatContext = {}) {
  const order = await prisma.order.findFirst({ where: { id, organizationId }, include: { events: { orderBy: { createdAt: 'asc' } } } });
  if (!order) throw ApiError.notFound('Order', id);
  const { events, ...rest } = order;
  return {
    ...formatOrder(rest, ctx),
    events: events.map((e) => ({ id: e.id, type: e.type, message: eventMessage(e.type, (e.data ?? {}) as Record<string, unknown>), actor: e.actor, data: e.data, created_at: e.createdAt.toISOString() })),
  };
}

const updateSchema = z
  .object({
    fulfillment_status: z.enum(FULFILLMENT_STATUSES).optional(),
    notes: z.string().max(10_000).nullable().optional(),
  })
  .strict();

export async function updateOrder(organizationId: string, id: string, body: unknown, actor: string, ctx: FormatContext = {}) {
  const r = updateSchema.safeParse(body ?? {});
  if (!r.success) {
    const errors: Record<string, string[]> = {};
    for (const i of r.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const order = await prisma.order.findFirst({ where: { id, organizationId } });
  if (!order) throw ApiError.notFound('Order', id);
  const input = r.data;
  const data: Prisma.OrderUpdateInput = {};
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  if (input.fulfillment_status && input.fulfillment_status !== order.fulfillmentStatus && isImportedOrder(order)) {
    throw ApiError.validationError({ fulfillment_status: ['This order was copied from another environment by a restore. It is a record only: it cannot be fulfilled, refunded or changed.'] });
  }
  if (input.fulfillment_status && input.fulfillment_status !== order.fulfillmentStatus) {
    data.fulfillmentStatus = input.fulfillment_status;
    events.push({ type: 'fulfillment_changed', data: { from: order.fulfillmentStatus, to: input.fulfillment_status } });
  }
  if (input.notes !== undefined && (input.notes ?? null) !== order.notes) {
    data.notes = input.notes;
    events.push({ type: 'notes_changed', data: {} });
  }
  if (!events.length) return getOrder(organizationId, id, ctx);
  const updated = await prisma.order.update({ where: { id }, data });
  for (const e of events) await addOrderEvent(id, e.type, actor, e.data);
  if (data.fulfillmentStatus === 'fulfilled') await emitOrderWebhook(updated, 'order.fulfilled');
  return getOrder(organizationId, id, ctx);
}

const CSV_HEADER = ['id', 'created_at', 'status', 'fulfillment_status', 'provider', 'provider_ref', 'test_mode', 'currency', 'subtotal', 'tax', 'shipping', 'total', 'email', 'name', 'items', 'notes'];

/** CSV export (up to 10,000 orders), formula-injection safe; amounts in minor units. */
export async function exportOrdersCsv(organizationId: string, query: Record<string, unknown>): Promise<string> {
  const where = whereFor(organizationId, query);
  const rows = await prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: 10_000 });
  const lines = [CSV_HEADER.map(csvCell).join(',')];
  for (const o of rows) {
    const items = (o.lines as unknown as OrderLine[]).map((l) => `${l.quantity} x ${l.sku}`).join('; ');
    lines.push(
      [o.id, o.createdAt.toISOString(), o.status, o.fulfillmentStatus, o.provider, o.providerRef, o.testMode, o.currency, o.subtotal, o.tax, o.shipping, o.total, o.email, o.name, items, o.notes]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\r\n') + '\r\n';
}
