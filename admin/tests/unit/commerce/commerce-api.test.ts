import { describe, it, expect, afterEach } from 'vitest';
import { vi } from 'vitest';
import { commerceApi, CommerceApiError, toOrder, toSettings } from '@/lib/commerce/api';
import { providerDashboardUrl } from '@/lib/commerce/providers';
import { mockFetch, bodyOf } from '../forms/helpers';
import { apiOrder } from './fixtures';

afterEach(() => vi.unstubAllGlobals());


describe('commerce settings normalization', () => {
  it('maps snake_case settings, keeping only credential status (never values)', () => {
    const s = toSettings({
      test_only: true,
      catalog: { installed: false, missing: ['products'] },
      providers: [
        {
          provider: 'stripe',
          enabled: true,
          mode: 'test',
          credentials: { secret_key: { set: true, last4: '1234', value: 'sk_test_should_never_be_kept' }, webhook_secret: { set: false } },
          webhook_url: 'https://api.example.com/v2/commerce/webhooks/stripe/env_1',
        },
      ],
    });
    expect(s.testOnly).toBe(true);
    expect(s.catalogInstalled).toBe(false);
    expect(s.catalogMissing).toEqual(['products']);
    const stripe = s.providers.find((p) => p.provider === 'stripe')!;
    expect(stripe.credentials.secret_key).toEqual({ set: true, last4: '1234' });
    expect(JSON.stringify(s)).not.toContain('sk_test_should_never_be_kept');
    expect(stripe.webhookUrl).toContain('/webhooks/stripe/');
    // Every provider is listed, even when the API leaves one out
    expect(s.providers.map((p) => p.provider)).toEqual(['stripe', 'paypal', 'shopify', 'amazon_pay']);
    expect(s.providers.find((p) => p.provider === 'paypal')).toMatchObject({ enabled: false, mode: 'test' });
  });

  it('accepts providers as an object keyed by provider', () => {
    const s = toSettings({ providers: { paypal: { enabled: true, mode: 'live', credentials: { client_id: { set: true, last4: 'abcd' } } } } });
    expect(s.providers.find((p) => p.provider === 'paypal')).toMatchObject({ enabled: true, mode: 'live' });
    expect(s.catalogInstalled).toBe(true);
  });
});

describe('order normalization', () => {
  it('maps an order with lines, totals, address and timeline', () => {
    const o = toOrder(apiOrder);
    expect(o).toMatchObject({ id: 'ord_1', provider: 'stripe', providerRef: 'cs_test_123', status: 'paid', fulfillmentStatus: 'unfulfilled', total: 4100, testMode: true, itemCount: 2 });
    expect(o.lines[0]).toMatchObject({ sku: 'EO-GUJI-340-WB', variantTitle: '340 g / Whole bean', unitPrice: 1800, total: 3600 });
    expect(o.shippingAddress).toMatchObject({ line1: '1 Analytical Way', postalCode: 'N1 9GU', country: 'GB' });
    expect(o.events.map((e) => e.type)).toEqual(['order.created', 'order.paid']);
  });
});

describe('commerceApi requests', () => {
  it('reads settings through the proxy', async () => {
    const f = mockFetch({ 'GET /api/commerce/settings': { data: { test_only: false, providers: [] } } });
    const s = await commerceApi.settings();
    expect(s.testOnly).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('updates a provider with only the credentials that changed', async () => {
    const f = mockFetch({ 'PATCH /api/commerce/providers/stripe': { data: { provider: 'stripe', enabled: true, mode: 'test', credentials: { secret_key: { set: true, last4: '4242' } } } } });
    const p = await commerceApi.updateProvider('stripe', { enabled: true, credentials: { secret_key: 'sk_test_x4242', webhook_secret: null } });
    expect(bodyOf(f.mock.calls[0]!)).toEqual({ enabled: true, credentials: { secret_key: 'sk_test_x4242', webhook_secret: null } });
    expect(p?.credentials.secret_key).toEqual({ set: true, last4: '4242' });
  });

  it('runs a connection test', async () => {
    mockFetch({ 'POST /api/commerce/providers/paypal/test': { data: { ok: false, message: 'invalid_client' } } });
    expect(await commerceApi.testProvider('paypal')).toEqual({ ok: false, message: 'invalid_client' });
  });

  it('installs the catalog template', async () => {
    const f = mockFetch({ 'POST /api/commerce/catalog/install': { data: { installed: true } } });
    await commerceApi.installCatalog();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('lists orders with filters and paging', async () => {
    const f = mockFetch({ 'GET /api/commerce/orders': { data: [apiOrder], meta: { count: 41, next_page: 2, previous_page: null } } });
    const r = await commerceApi.orders({ status: 'paid', q: 'ada', provider: '', page: 1, page_size: 20 });
    const url = new URL(String(f.mock.calls[0]![0]), 'http://localhost');
    expect(url.searchParams.get('status')).toBe('paid');
    expect(url.searchParams.get('q')).toBe('ada');
    expect(url.searchParams.has('provider')).toBe(false);
    expect(r).toMatchObject({ count: 41, nextPage: 2 });
    expect(r.data[0]!.id).toBe('ord_1');
  });

  it('gets and updates an order', async () => {
    const f = mockFetch({
      'GET /api/commerce/orders/ord_1': { data: apiOrder },
      'PATCH /api/commerce/orders/ord_1': { data: { ...apiOrder, fulfillment_status: 'fulfilled' } },
    });
    expect((await commerceApi.order('ord_1')).id).toBe('ord_1');
    const o = await commerceApi.updateOrder('ord_1', { fulfillment_status: 'fulfilled' });
    expect(o.fulfillmentStatus).toBe('fulfilled');
    expect(bodyOf(f.mock.calls[1]!)).toEqual({ fulfillment_status: 'fulfilled' });
  });

  it('builds the CSV export URL with the same filters, without paging', () => {
    const url = commerceApi.exportUrl({ status: 'paid', page: 3, page_size: 20, from: '2026-12-01' });
    expect(url).toBe('/api/commerce/orders/export.csv?status=paid&from=2026-12-01');
  });

  it('raises the API error message and code', async () => {
    mockFetch({ 'PATCH /api/commerce/providers/stripe': () => new Response(JSON.stringify({ code: 'LIVE_NOT_ALLOWED', message: 'Live credentials are refused on this server' }), { status: 422 }) });
    const err = await commerceApi.updateProvider('stripe', { mode: 'live' }).catch((e) => e);
    expect(err).toBeInstanceOf(CommerceApiError);
    expect(err).toMatchObject({ status: 422, code: 'LIVE_NOT_ALLOWED', message: 'Live credentials are refused on this server' });
  });
});

describe('provider dashboard links', () => {
  it('prefers the API link, then builds Stripe and PayPal links from the reference', () => {
    expect(providerDashboardUrl({ provider: 'shopify', providerRef: '1', providerUrl: 'https://admin.shopify.com/store/x/orders/1', testMode: true })).toBe('https://admin.shopify.com/store/x/orders/1');
    expect(providerDashboardUrl({ provider: 'stripe', providerRef: 'pi_1', testMode: true })).toBe('https://dashboard.stripe.com/test/payments/pi_1');
    expect(providerDashboardUrl({ provider: 'stripe', providerRef: 'cs_1', testMode: false })).toBe('https://dashboard.stripe.com/search?query=cs_1');
    expect(providerDashboardUrl({ provider: 'paypal', providerRef: 'CAP1', testMode: true })).toBe('https://www.sandbox.paypal.com/activity/payment/CAP1');
    expect(providerDashboardUrl({ provider: 'shopify', providerRef: '1', testMode: true })).toBeNull();
    expect(providerDashboardUrl({ provider: 'stripe', providerRef: null, testMode: true })).toBeNull();
  });
});
