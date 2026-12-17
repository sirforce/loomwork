import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { mockFetch, bodyOf } from '../forms/helpers';
import { apiOrder } from './fixtures';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/commerce/orders' }));

import { OrdersList } from '@/components/commerce/orders-list';
import { OrderDetail } from '@/components/commerce/order-detail';

beforeEach(() => push.mockReset());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const live = { ...apiOrder, id: 'ord_2', number: '1002', test_mode: false, status: 'pending', provider: 'paypal', currency: 'EUR', total: 123456, email: 'grace@example.com', name: 'Grace Hopper' };

describe('Commerce → Orders list', () => {
  it('lists orders with status badges, the Test badge and formatted totals', async () => {
    mockFetch({ 'GET /api/commerce/orders': { data: [apiOrder, live], meta: { count: 2, next_page: null, previous_page: null } } });
    render(<OrdersList />);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row');
    const first = rows.find((r) => within(r).queryByText('Ada Lovelace'))!;
    expect(within(first).getByText(/\$41\.00/)).toBeTruthy();
    expect(within(first).getByText('Paid')).toBeTruthy();
    expect(within(first).getByText('Unfulfilled')).toBeTruthy();
    expect(within(first).getByText('Test')).toBeTruthy();
    expect(within(first).getByText('Stripe')).toBeTruthy();
    const second = rows.find((r) => within(r).queryByText('Grace Hopper'))!;
    expect(within(second).getByText(/€1,234\.56/)).toBeTruthy();
    expect(within(second).queryByText('Test')).toBeNull();
    expect(within(second).getByText('PayPal')).toBeTruthy();
    expect(within(first).getByRole('link', { name: /1001/ }).getAttribute('href')).toBe('/commerce/orders/ord_1');
  });

  it('filters by status, fulfilment, provider and date, and searches', async () => {
    const f = mockFetch({ 'GET /api/commerce/orders': { data: [], meta: { count: 0 } } });
    render(<OrdersList />);
    await screen.findByText(/no orders/i);
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'paid' } });
    fireEvent.change(screen.getByLabelText('Fulfilment'), { target: { value: 'unfulfilled' } });
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'stripe' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByRole('searchbox', { name: /search orders/i }), { target: { value: 'ada' } });
    await waitFor(() => {
      const u = new URL(String(f.mock.calls.at(-1)![0]), 'http://localhost');
      expect(Object.fromEntries(u.searchParams)).toMatchObject({ status: 'paid', fulfillment_status: 'unfulfilled', provider: 'stripe', from: '2026-12-01', q: 'ada' });
    });
    // The CSV export carries the same filters
    const exportLink = screen.getByRole('link', { name: /export csv/i });
    expect(exportLink.getAttribute('href')).toContain('/api/commerce/orders/export.csv?');
    expect(exportLink.getAttribute('href')).toContain('status=paid');
    expect(exportLink.getAttribute('href')).toContain('provider=stripe');
  });

  it('shows an empty state that points to settings when there are no orders', async () => {
    mockFetch({ 'GET /api/commerce/orders': { data: [], meta: { count: 0 } } });
    render(<OrdersList />);
    expect(await screen.findByText(/no orders yet/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /commerce settings/i }).getAttribute('href')).toBe('/settings/commerce');
  });

  it('shows loading skeletons, then errors with a retry', async () => {
    mockFetch({ 'GET /api/commerce/orders': () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) });
    render(<OrdersList />);
    expect(screen.getByLabelText(/loading orders/i)).toBeTruthy();
    expect(await screen.findByText('boom')).toBeTruthy();
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
  });

  it('pages through results', async () => {
    const f = mockFetch({ 'GET /api/commerce/orders': { data: [apiOrder], meta: { count: 60, next_page: 2, previous_page: null } } });
    render(<OrdersList />);
    await screen.findByText('Ada Lovelace');
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => expect(new URL(String(f.mock.calls.at(-1)![0]), 'http://localhost').searchParams.get('page')).toBe('2'));
  });
});

describe('Commerce → Order detail', () => {
  it('shows lines, totals, customer, address, provider link and timeline', async () => {
    mockFetch({ 'GET /api/commerce/orders/ord_1': { data: apiOrder } });
    render(<OrderDetail id="ord_1" />);
    expect(await screen.findByRole('heading', { name: /order 1001/i })).toBeTruthy();
    expect(screen.getByText('Test mode')).toBeTruthy();
    expect(screen.getByText('Ethiopia Guji')).toBeTruthy();
    expect(screen.getByText('340 g / Whole bean')).toBeTruthy();
    expect(screen.getByText('EO-GUJI-340-WB')).toBeTruthy();
    expect(screen.getAllByText('$18.00').length).toBeGreaterThan(0);
    expect(screen.getByText('$36.00', { selector: '[data-total="subtotal"]' })).toBeTruthy();
    expect(screen.getByText('$5.00', { selector: '[data-total="shipping"]' })).toBeTruthy();
    expect(screen.getByText('$41.00', { selector: '[data-total="total"]' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ada@example.com' }).getAttribute('href')).toBe('mailto:ada@example.com');
    expect(screen.getByText('1 Analytical Way')).toBeTruthy();
    expect(screen.getByText('cs_test_123')).toBeTruthy();
    expect(screen.getByRole('link', { name: /open in stripe/i }).getAttribute('href')).toBe('https://dashboard.stripe.com/test/search?query=cs_test_123');
    const timeline = screen.getByRole('list', { name: /timeline/i });
    expect(within(timeline).getByText('Order created')).toBeTruthy();
    expect(within(timeline).getByText('Stripe checkout.session.completed')).toBeTruthy();
  });

  it('changes the fulfilment status', async () => {
    const f = mockFetch({
      'GET /api/commerce/orders/ord_1': { data: apiOrder },
      'PATCH /api/commerce/orders/ord_1': (_u: URL, init: RequestInit) => ({ data: { ...apiOrder, ...JSON.parse(String(init.body)) } }),
    });
    render(<OrderDetail id="ord_1" />);
    fireEvent.change(await screen.findByLabelText(/fulfilment status/i), { target: { value: 'fulfilled' } });
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    expect(bodyOf(f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!)).toEqual({ fulfillment_status: 'fulfilled' });
    await waitFor(() => expect((screen.getByLabelText(/fulfilment status/i) as HTMLSelectElement).value).toBe('fulfilled'));
  });

  it('saves notes', async () => {
    const f = mockFetch({
      'GET /api/commerce/orders/ord_1': { data: apiOrder },
      'PATCH /api/commerce/orders/ord_1': (_u: URL, init: RequestInit) => ({ data: { ...apiOrder, ...JSON.parse(String(init.body)) } }),
    });
    render(<OrderDetail id="ord_1" />);
    fireEvent.change(await screen.findByLabelText(/notes/i), { target: { value: 'Gift wrap please' } });
    fireEvent.click(screen.getByRole('button', { name: /save notes/i }));
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    expect(bodyOf(f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!)).toEqual({ notes: 'Gift wrap please' });
  });

  it('explains a missing order', async () => {
    mockFetch({ 'GET /api/commerce/orders/nope': () => new Response(JSON.stringify({ error: 'Order not found' }), { status: 404 }) });
    render(<OrderDetail id="nope" />);
    expect(await screen.findByText(/order not found/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /back to orders/i }).getAttribute('href')).toBe('/commerce/orders');
  });
});
