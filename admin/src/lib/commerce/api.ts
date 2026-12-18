/**
 * Browser client for the commerce admin API (spec 057).
 *
 * Every call goes to the same-origin proxy at /api/commerce/..., which checks the
 * user's role, adds the active environment's write key and the actor header, and
 * forwards to /v2/admin/commerce/... on the CMS API. Keys never reach the browser.
 *
 * All admin paths the UI uses live here (relative to /v2/admin/commerce/):
 *   GET    settings/                     test-only flag, catalog state, providers (credential status only)
 *   PATCH  providers/:provider/          { enabled?, mode?, credentials?: { key: string | null } }
 *   POST   providers/:provider/test/     connection test → { ok, message }
 *   POST   catalog/install/              install the "Commerce catalog" template
 *   GET    orders/                       ?status&fulfillment_status&provider&from&to&q&page&page_size
 *   GET    orders/export.csv             same filters, CSV file
 *   GET    orders/:id/                   detail with lines, address and events
 *   PATCH  orders/:id/                   { fulfillment_status?, notes? }
 *
 * Responses are normalized: the API speaks snake_case; the UI uses camelCase.
 * Credential values are never kept: only { set, last4 } survives normalization.
 */
import {
  type WebhookCheck,
  PROVIDER_IDS,
  type Address,
  type CommerceSettings,
  type ConnectionTestResult,
  type CredentialStatus,
  type FulfillmentStatus,
  type Order,
  type OrderEvent,
  type OrderFilters,
  type OrderLine,
  type OrderPatch,
  type OrderStatus,
  type OrderSummary,
  type Paged,
  type ProviderId,
  type ProviderPatch,
  type ProviderSettings,
} from './types';
import { proxyFetch } from '@/lib/proxy-fetch';

export const COMMERCE_PROXY = '/api/commerce';

export class CommerceApiError extends Error {
  constructor(
    public status: number,
    public code: string | undefined,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'CommerceApiError';
  }
}

type Json = Record<string, unknown>;
const pick = <T>(o: Json, ...keys: string[]): T | undefined => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k] as T;
  return undefined;
};
const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v));
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);
const numOrNull = (v: unknown): number | null => (v === undefined || v === null || v === '' ? null : num(v));

// ---------------------------------------------------------------------------
// Settings

function toCredentials(o: unknown): Record<string, CredentialStatus> {
  const out: Record<string, CredentialStatus> = {};
  if (!o || typeof o !== 'object') return out;
  for (const [key, raw] of Object.entries(o as Json)) {
    if (raw && typeof raw === 'object') {
      const r = raw as Json;
      out[key] = { set: Boolean(r.set ?? r.configured), last4: str(pick(r, 'last4', 'last_4', 'hint')) };
    } else {
      // A bare boolean means "set"; anything else is ignored so values never linger
      out[key] = { set: raw === true, last4: null };
    }
  }
  return out;
}

export function toProvider(o: Json, id?: ProviderId): ProviderSettings {
  const test = pick<Json>(o, 'last_test', 'lastTest');
  return {
    provider: (id ?? o.provider ?? o.id) as ProviderId,
    enabled: Boolean(o.enabled),
    mode: o.mode === 'live' ? 'live' : 'test',
    credentials: toCredentials(o.credentials),
    webhookUrl: str(pick(o, 'webhook_url', 'webhookUrl')),
    ...(Array.isArray(o.webhook_events) && o.webhook_events.every((e: unknown) => typeof e === 'string') && o.webhook_events.length > 0 && { webhookEvents: o.webhook_events as string[] }),
    lastTest: test ? { ok: Boolean(test.ok), message: String(test.message ?? ''), at: str(pick(test, 'at', 'tested_at')) } : null,
    webhookCheck: toWebhookCheck(pick<Json>(o, 'webhook_check', 'webhookCheck')),
  };
}

const WEBHOOK_STATES = ['registered', 'missing_events', 'disabled', 'not_registered', 'other_environment', 'unknown', 'unsupported'];
export function toWebhookCheck(o: Json | null | undefined): WebhookCheck | null {
  if (!o || typeof o !== 'object' || !WEBHOOK_STATES.includes(String(o.state))) return null;
  return { state: o.state as WebhookCheck['state'], blocks: o.blocks === true, message: String(o.message ?? ''), checkedAt: str(pick(o, 'checked_at', 'checkedAt')) };
}

const emptyProvider = (provider: ProviderId): ProviderSettings => ({ provider, enabled: false, mode: 'test', credentials: {}, webhookUrl: null, lastTest: null });

export function toSettings(o: Json): CommerceSettings {
  const raw = o.providers;
  const list: ProviderSettings[] = Array.isArray(raw)
    ? (raw as Json[]).map((p) => toProvider(p))
    : raw && typeof raw === 'object'
      ? Object.entries(raw as Json).map(([id, p]) => toProvider(p as Json, id as ProviderId))
      : [];
  const catalog = (o.catalog as Json | undefined) ?? {};
  const missing = (pick<string[]>(catalog, 'missing') ?? pick<string[]>(o, 'catalog_missing') ?? []) as string[];
  const installed = pick<boolean>(catalog, 'installed') ?? pick<boolean>(o, 'catalog_installed') ?? missing.length === 0;
  return {
    testOnly: Boolean(pick(o, 'test_only', 'testOnly')),
    catalogInstalled: Boolean(installed),
    catalogMissing: missing,
    providers: PROVIDER_IDS.map((id) => list.find((p) => p.provider === id) ?? emptyProvider(id)),
  };
}

// ---------------------------------------------------------------------------
// Orders

function toAddress(o: unknown): Address | null {
  if (!o || typeof o !== 'object') return null;
  const a = o as Json;
  return {
    name: str(a.name),
    line1: str(pick(a, 'line1', 'line_1', 'address1')),
    line2: str(pick(a, 'line2', 'line_2', 'address2')),
    city: str(a.city),
    region: str(pick(a, 'region', 'state', 'province')),
    postalCode: str(pick(a, 'postal_code', 'postalCode', 'zip')),
    country: str(pick(a, 'country', 'country_code')),
    phone: str(a.phone),
  };
}

function toLine(o: Json): OrderLine {
  const quantity = num(o.quantity, 1);
  const unitPrice = num(pick(o, 'unit_price', 'unitPrice', 'price'));
  return {
    sku: String(o.sku ?? ''),
    title: String(o.title ?? o.sku ?? ''),
    variantTitle: str(pick(o, 'variant_title', 'variantTitle')),
    quantity,
    unitPrice,
    total: num(pick(o, 'total', 'line_total'), unitPrice * quantity),
  };
}

function toEvent(o: Json, i: number): OrderEvent {
  const createdAt = String(pick(o, 'created_at', 'createdAt', 'at') ?? '');
  return {
    id: String(o.id ?? `${o.type}-${createdAt}-${i}`),
    type: String(o.type ?? 'event'),
    message: str(pick(o, 'message', 'description')),
    actor: str(o.actor),
    data: (o.data as Record<string, unknown>) ?? {},
    createdAt,
  };
}

export function toOrderSummary(o: Json): OrderSummary {
  const lines = Array.isArray(o.lines) ? (o.lines as Json[]) : [];
  return {
    id: String(o.id),
    number: str(pick(o, 'number', 'order_number')),
    provider: String(o.provider ?? '') as ProviderId,
    providerRef: str(pick(o, 'provider_ref', 'providerRef')),
    status: (o.status as OrderStatus) ?? 'pending',
    fulfillmentStatus: (pick<FulfillmentStatus>(o, 'fulfillment_status', 'fulfillmentStatus') ?? 'unfulfilled') as FulfillmentStatus,
    currency: String(o.currency ?? 'USD').toUpperCase(),
    total: num(o.total),
    email: str(o.email),
    name: str(o.name),
    itemCount: num(pick(o, 'item_count', 'itemCount'), lines.reduce((n, l) => n + num(l.quantity, 1), 0)),
    testMode: Boolean(pick(o, 'test_mode', 'testMode')),
    imported: pick(o, 'imported') === true,
    createdAt: String(pick(o, 'created_at', 'createdAt') ?? ''),
    updatedAt: str(pick(o, 'updated_at', 'updatedAt')),
  };
}

export function toOrder(o: Json): Order {
  const lines = (Array.isArray(o.lines) ? (o.lines as Json[]) : []).map(toLine);
  const events = (pick<Json[]>(o, 'events', 'timeline') ?? []) as Json[];
  return {
    ...toOrderSummary(o),
    subtotal: num(o.subtotal, lines.reduce((n, l) => n + l.total, 0)),
    tax: numOrNull(o.tax),
    shipping: numOrNull(o.shipping),
    shippingAddress: toAddress(pick(o, 'shipping_address', 'shippingAddress')),
    lines,
    notes: String(o.notes ?? ''),
    providerUrl: str(pick(o, 'provider_url', 'providerUrl')),
    paidAt: str(pick(o, 'paid_at', 'paidAt')),
    events: events.map(toEvent),
  };
}

// ---------------------------------------------------------------------------

/** The proxy URL for an API path. The Admin UI redirects trailing slashes away; the proxy adds them back. */
export const proxyUrl = (path: string) => `${COMMERCE_PROXY}${path.replace(/\/+(\?|$)/, '$1')}`;

async function request<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await proxyFetch(proxyUrl(path), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Json;
    const message = String(body.message ?? body.error ?? body.detail ?? `Request failed (${res.status})`);
    throw new CommerceApiError(res.status, body.code as string | undefined, message, body.details);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
export const query = (params: object) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};
const data = <T>(r: unknown): T => ((r as { data?: T } | undefined)?.data ?? (r as T));

export const commerceApi = {
  async settings(): Promise<CommerceSettings> {
    return toSettings(data<Json>(await request('/settings/')) ?? {});
  },
  /** Returns the provider's new settings when the API sends them back. */
  async updateProvider(provider: ProviderId, patch: ProviderPatch): Promise<ProviderSettings | null> {
    const r = await request<{ data?: Json } | undefined>(`/providers/${provider}/`, { method: 'PATCH', ...json(patch) });
    return r?.data ? toProvider(r.data, provider) : null;
  },
  async testProvider(provider: ProviderId): Promise<ConnectionTestResult> {
    const d = data<Json>(await request(`/providers/${provider}/test/`, { method: 'POST', ...json({}) })) ?? {};
    return { ok: Boolean(d.ok), message: String(d.message ?? (d.ok ? 'Connected' : 'Connection failed')) };
  },
  /** Ask the provider whether it has this environment's webhook address (spec 064 §7.3). */
  async checkWebhook(provider: ProviderId): Promise<WebhookCheck | null> {
    return toWebhookCheck(data<Json>(await request(`/providers/${provider}/webhook-check/`, { method: 'POST', ...json({}) })));
  },
  installCatalog(): Promise<unknown> {
    return request('/catalog/install/', { method: 'POST', ...json({}) });
  },

  async orders(filters: OrderFilters = {}): Promise<Paged<OrderSummary>> {
    const r = (await request(`/orders/${query(filters)}`)) as { data: Json[]; meta?: Json };
    const meta = r.meta ?? {};
    return {
      data: r.data.map(toOrderSummary),
      count: num(meta.count, r.data.length),
      nextPage: (meta.next_page as number | null) ?? null,
      previousPage: (meta.previous_page as number | null) ?? null,
    };
  },
  async order(id: string): Promise<Order> {
    return toOrder(data<Json>(await request(`/orders/${encodeURIComponent(id)}/`)));
  },
  async updateOrder(id: string, patch: OrderPatch): Promise<Order> {
    const r = await request<{ data?: Json } | undefined>(`/orders/${encodeURIComponent(id)}/`, { method: 'PATCH', ...json(patch) });
    return r?.data ? toOrder(r.data) : this.order(id);
  },
  exportUrl(filters: OrderFilters = {}): string {
    const { page: _p, page_size: _s, ...rest } = filters;
    void _p;
    void _s;
    return `${COMMERCE_PROXY}/orders/export.csv${query(rest)}`;
  },
};
