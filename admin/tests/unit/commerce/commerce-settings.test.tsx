import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { CommerceSettings } from '@/components/commerce/commerce-settings';
import { mockFetch, bodyOf } from '../forms/helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settings = (over: Record<string, unknown> = {}) => ({
  data: {
    test_only: true,
    catalog: { installed: true, missing: [] },
    providers: [
      {
        provider: 'stripe',
        enabled: true,
        mode: 'test',
        credentials: { secret_key: { set: true, last4: '1234' }, webhook_secret: { set: false } },
        webhook_url: 'https://api.example.com/v2/commerce/webhooks/stripe/env_abc',
      },
      { provider: 'paypal', enabled: false, mode: 'test', credentials: {}, webhook_url: 'https://api.example.com/v2/commerce/webhooks/paypal/env_abc' },
    ],
    ...over,
  },
});

const card = (name: string) => screen.getByRole('region', { name });

describe('Settings → Commerce', () => {
  it('shows one card per provider and the test-only banner', async () => {
    mockFetch({ 'GET /api/commerce/settings': settings() });
    render(<CommerceSettings />);
    expect(await screen.findByRole('region', { name: 'Stripe' })).toBeTruthy();
    for (const name of ['PayPal', 'Shopify', 'Amazon Pay']) expect(card(name)).toBeTruthy();
    expect(screen.getByText('Test-only environment')).toBeTruthy();
    // Live mode is disabled with an explanation
    const live = within(card('Stripe')).getByRole('radio', { name: /live/i });
    expect((live as HTMLInputElement).disabled).toBe(true);
    expect(within(card('Stripe')).getAllByText(/refuses live credentials/i).length).toBeGreaterThan(0);
  });

  it('shows credential status, never values, with write-only inputs', async () => {
    mockFetch({ 'GET /api/commerce/settings': settings() });
    render(<CommerceSettings />);
    const stripe = await screen.findByRole('region', { name: 'Stripe' });
    expect(within(stripe).getByText(/configured · ends with 1234/i)).toBeTruthy();
    expect(within(stripe).getAllByText(/not set/i).length).toBeGreaterThan(0);
    // Password inputs only appear when replacing; none holds a value
    fireEvent.click(within(stripe).getByRole('button', { name: /replace secret key/i }));
    const input = within(stripe).getByLabelText(/new secret key/i) as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    expect(input.getAttribute('autocomplete')).toBe('off');
  });

  it('saves a replaced credential and forgets the typed value', async () => {
    const f = mockFetch({
      'GET /api/commerce/settings': settings(),
      'PATCH /api/commerce/providers/stripe': {
        data: { provider: 'stripe', enabled: true, mode: 'test', credentials: { secret_key: { set: true, last4: '9999' }, webhook_secret: { set: false } } },
      },
    });
    render(<CommerceSettings />);
    const stripe = await screen.findByRole('region', { name: 'Stripe' });
    fireEvent.click(within(stripe).getByRole('button', { name: /replace secret key/i }));
    fireEvent.change(within(stripe).getByLabelText(/new secret key/i), { target: { value: 'sk_test_abc9999' } });
    fireEvent.click(within(stripe).getByRole('button', { name: /save secret key/i }));
    await waitFor(() => expect(within(stripe).getByText(/ends with 9999/i)).toBeTruthy());
    const patch = f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!;
    expect(bodyOf(patch)).toEqual({ credentials: { secret_key: 'sk_test_abc9999' } });
    expect(within(stripe).queryByLabelText(/new secret key/i)).toBeNull();
    expect(document.body.innerHTML).not.toContain('sk_test_abc9999');
  });

  it('clears a credential after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const f = mockFetch({ 'GET /api/commerce/settings': settings(), 'PATCH /api/commerce/providers/stripe': null });
    render(<CommerceSettings />);
    const stripe = await screen.findByRole('region', { name: 'Stripe' });
    fireEvent.click(within(stripe).getByRole('button', { name: /clear secret key/i }));
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    const patch = f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!;
    expect(bodyOf(patch)).toEqual({ credentials: { secret_key: null } });
  });

  it('enables a provider', async () => {
    const f = mockFetch({ 'GET /api/commerce/settings': settings(), 'PATCH /api/commerce/providers/paypal': null });
    render(<CommerceSettings />);
    const paypal = await screen.findByRole('region', { name: 'PayPal' });
    fireEvent.click(within(paypal).getByRole('switch', { name: /enable paypal/i }));
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    expect(bodyOf(f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!)).toEqual({ enabled: true });
  });

  it('shows the webhook URL with a copy button and the events to subscribe', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mockFetch({ 'GET /api/commerce/settings': settings() });
    render(<CommerceSettings />);
    const stripe = await screen.findByRole('region', { name: 'Stripe' });
    expect((within(stripe).getByRole('textbox', { name: /webhook url/i }) as HTMLInputElement).value).toBe('https://api.example.com/v2/commerce/webhooks/stripe/env_abc');
    fireEvent.click(within(stripe).getByRole('button', { name: /copy webhook url/i }));
    expect(writeText).toHaveBeenCalledWith('https://api.example.com/v2/commerce/webhooks/stripe/env_abc');
    expect(within(stripe).getByText('checkout.session.completed')).toBeTruthy();
    expect(within(stripe).getByText('charge.refunded')).toBeTruthy();
    // Dashboard links open in a new tab
    const link = within(stripe).getByRole('link', { name: /api keys/i });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('lists every event the API needs, from the API itself, so the page and the server cannot disagree', async () => {
    const events = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired', 'charge.refunded', 'a.new.event'];
    const providers = settings().data.providers.map((p) => (p.provider === 'stripe' ? { ...p, webhook_events: events } : p));
    mockFetch({ 'GET /api/commerce/settings': settings({ providers }) });
    render(<CommerceSettings />);
    const stripe = within(await screen.findByRole('region', { name: 'Stripe' }));
    for (const e of events) expect(stripe.getByText(e)).toBeTruthy();
    // Delayed payment methods (bank debits) are confirmed by the two async events: the page says why they matter
    expect(stripe.getByText(/async_payment.*bank debit|bank debit.*async_payment/i)).toBeTruthy();
  });

  it('runs a connection test and shows the result', async () => {
    mockFetch({
      'GET /api/commerce/settings': settings(),
      'POST /api/commerce/providers/stripe/test': { data: { ok: true, message: 'Connected to Stripe (test mode)' } },
    });
    render(<CommerceSettings />);
    const stripe = await screen.findByRole('region', { name: 'Stripe' });
    fireEvent.click(within(stripe).getByRole('button', { name: /test connection/i }));
    expect(await within(stripe).findByText('Connected to Stripe (test mode)')).toBeTruthy();
  });

  it('checks whether Stripe has this environment\'s webhook address and says what is wrong (spec 064 §7.3)', async () => {
    const check = { state: 'other_environment', blocks: true, message: 'This Stripe account sends its events to another environment (https://api.example.com/v2/commerce/webhooks/stripe/env_prod), not to this one.', checked_at: '2026-12-18T10:00:00.000Z' };
    const calls = mockFetch({ 'GET /api/commerce/settings': settings(), 'POST /api/commerce/providers/stripe/webhook-check': { data: check } });
    render(<CommerceSettings />);
    const stripe = within(await screen.findByRole('region', { name: 'Stripe' }));
    fireEvent.click(stripe.getByRole('button', { name: 'Check this address at Stripe' }));
    const status = await stripe.findByText(/sends its events to another environment/);
    expect(status.textContent).toMatch(/Stripe cannot be switched on until then/);
    expect(calls.mock.calls.some((c) => String(c[0]).includes('/providers/stripe/webhook-check'))).toBe(true);
    // A provider that cannot be asked has no such button
    expect(within(card('PayPal')).queryByRole('button', { name: /Check this address/ })).toBeNull();
  });

  it('shows the last check that came with the settings', async () => {
    const providers = settings().data.providers.map((p) => (p.provider === 'stripe' ? { ...p, webhook_check: { state: 'registered', blocks: false, message: "Stripe has this environment's webhook address, with every event it needs." } } : p));
    mockFetch({ 'GET /api/commerce/settings': settings({ providers }) });
    render(<CommerceSettings />);
    expect(await within(await screen.findByRole('region', { name: 'Stripe' })).findByText(/with every event it needs/)).toBeTruthy();
  });

  it('says plainly that a disabled provider is not offered at checkout', async () => {
    mockFetch({ 'GET /api/commerce/settings': settings() });
    render(<CommerceSettings />);
    const paypal = await screen.findByRole('region', { name: 'PayPal' });
    expect(within(paypal).getByText(/Disabled: checkout doesn’t offer PayPal until you turn it on/)).toBeTruthy();
    // An enabled provider has no such line
    expect(within(card('Stripe')).queryByText(/checkout doesn’t offer/)).toBeNull();
  });

  it('offers to enable a disabled provider once its connection test succeeds', async () => {
    const f = mockFetch({
      'GET /api/commerce/settings': settings(),
      'POST /api/commerce/providers/paypal/test': { data: { ok: true, message: 'Connected to PayPal (sandbox)' } },
      'PATCH /api/commerce/providers/paypal': null,
    });
    render(<CommerceSettings />);
    const paypal = await screen.findByRole('region', { name: 'PayPal' });
    expect(within(paypal).queryByRole('button', { name: /enable paypal now/i })).toBeNull();
    fireEvent.click(within(paypal).getByRole('button', { name: /test connection/i }));
    expect(await within(paypal).findByText('Connected to PayPal (sandbox)')).toBeTruthy();
    const enable = within(paypal).getByRole('button', { name: /enable paypal now/i });
    expect(enable.className).toContain('min-h-[44px]');
    fireEvent.click(enable);
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    expect(bodyOf(f.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!)).toEqual({ enabled: true });
    await waitFor(() => expect(within(paypal).queryByRole('button', { name: /enable paypal now/i })).toBeNull());
    expect((within(paypal).getByRole('switch', { name: /enable paypal/i }) as HTMLElement).getAttribute('aria-checked')).toBe('true');
  });

  it('does not offer to enable after a failed test, or when already enabled', async () => {
    mockFetch({
      'GET /api/commerce/settings': settings(),
      'POST /api/commerce/providers/paypal/test': { data: { ok: false, message: 'Invalid client id' } },
      'POST /api/commerce/providers/stripe/test': { data: { ok: true, message: 'Connected to Stripe (test mode)' } },
    });
    render(<CommerceSettings />);
    const paypal = await screen.findByRole('region', { name: 'PayPal' });
    fireEvent.click(within(paypal).getByRole('button', { name: /test connection/i }));
    expect(await within(paypal).findByText('Invalid client id')).toBeTruthy();
    expect(within(paypal).queryByRole('button', { name: /enable paypal now/i })).toBeNull();
    const stripe = card('Stripe');
    fireEvent.click(within(stripe).getByRole('button', { name: /test connection/i }));
    expect(await within(stripe).findByText('Connected to Stripe (test mode)')).toBeTruthy();
    expect(within(stripe).queryByRole('button', { name: /enable stripe now/i })).toBeNull();
  });

  it('offers to install the commerce catalog when its collections are missing', async () => {
    let installed = false;
    const f = mockFetch({
      'GET /api/commerce/settings': () => settings({ catalog: { installed, missing: installed ? [] : ['products', 'product_categories'] } }),
      'POST /api/commerce/catalog/install': () => {
        installed = true;
        return { data: { installed: true } };
      },
    });
    render(<CommerceSettings />);
    fireEvent.click(await screen.findByRole('button', { name: /install commerce catalog/i }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /install commerce catalog/i })).toBeNull());
    expect(f.mock.calls.some((c) => String(c[0]).endsWith('/catalog/install'))).toBe(true);
  });

  it('explains when the user lacks the admin role', async () => {
    mockFetch({ 'GET /api/commerce/settings': () => new Response(JSON.stringify({ error: 'Requires ADMIN role or higher' }), { status: 403 }) });
    render(<CommerceSettings />);
    expect(await screen.findByText(/admin role/i)).toBeTruthy();
  });
});
