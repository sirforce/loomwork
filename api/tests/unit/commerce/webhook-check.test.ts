/**
 * Whether a payment provider knows this environment's webhook address (spec 064 §7.3). Each environment has its
 * own address at the provider. A key copied from another environment comes with that environment's address
 * registered, not this one's: payments would be taken here and never heard about.
 */
import { describe, it, expect, vi } from 'vitest';
import { checkStripeWebhook, classifyStripeEndpoints, type StripeEndpoint } from '../../../src/modules/commerce/webhook-check.js';
import { WEBHOOK_EVENTS } from '../../../src/modules/commerce/credentials.js';

const mine = 'https://api.example.test/v2/commerce/webhooks/stripe/org_target';
const theirs = 'https://api.example.test/v2/commerce/webhooks/stripe/org_source';
const all = WEBHOOK_EVENTS.stripe;
const ep = (over: Partial<StripeEndpoint> = {}): StripeEndpoint => ({ url: mine, status: 'enabled', enabled_events: [...all], ...over });

describe('classifying what Stripe has registered', () => {
  it('registered, with every event: fine', () => {
    expect(classifyStripeEndpoints(mine, [ep()])).toMatchObject({ state: 'registered', blocks: false, missing_events: [] });
    expect(classifyStripeEndpoints(mine, [ep({ enabled_events: ['*'] })])).toMatchObject({ state: 'registered' });
    // The same address written differently is the same address
    expect(classifyStripeEndpoints(mine, [ep({ url: `${mine.replace('https://api', 'HTTPS://API')}/` })])).toMatchObject({ state: 'registered' });
  });

  it('registered but missing events: says which, and does not block', () => {
    const r = classifyStripeEndpoints(mine, [ep({ enabled_events: ['checkout.session.completed'] })]);
    expect(r).toMatchObject({ state: 'missing_events', blocks: false });
    expect(r.missing_events).toEqual(all.filter((e) => e !== 'checkout.session.completed'));
    expect(r.message).toContain('charge.refunded');
  });

  it('registered but switched off at Stripe: blocks', () => {
    expect(classifyStripeEndpoints(mine, [ep({ status: 'disabled' })])).toMatchObject({ state: 'disabled', blocks: true });
  });

  it('only another environment\'s address is registered: blocks, and names it', () => {
    const r = classifyStripeEndpoints(mine, [ep({ url: theirs }), ep({ url: 'https://elsewhere.example.test/stripe' })]);
    expect(r).toMatchObject({ state: 'other_environment', blocks: true, other_addresses: [theirs] });
    expect(r.message).toContain(mine);
    expect(r.message).toMatch(/another environment/);
  });

  it('nothing registered for this environment: blocks', () => {
    expect(classifyStripeEndpoints(mine, [])).toMatchObject({ state: 'not_registered', blocks: true });
    expect(classifyStripeEndpoints(mine, [ep({ url: 'https://elsewhere.example.test/stripe' })])).toMatchObject({ state: 'not_registered', blocks: true });
  });
});

describe('asking Stripe', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('lists the endpoints with the environment\'s key and classifies them', async () => {
    const fetch = answer(200, { data: [{ url: theirs, status: 'enabled', enabled_events: all }], has_more: false });
    const r = await checkStripeWebhook({ secret_key: 'sk_test_not_a_real_key' }, mine, { fetch });
    expect(r).toMatchObject({ state: 'other_environment', blocks: true, provider: 'stripe', address: mine });
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/webhook_endpoints?limit=100');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk_test_not_a_real_key');
    expect(JSON.stringify(r)).not.toContain('sk_test_not_a_real_key');
  });

  it('when Stripe will not say (a restricted key, or it cannot be reached), it is unknown and does not block', async () => {
    const denied = await checkStripeWebhook({ secret_key: 'rk_test_restricted' }, mine, { fetch: answer(403, { error: { message: 'This key does not have the required permissions.' } }) });
    expect(denied).toMatchObject({ state: 'unknown', blocks: false });
    expect(denied.message).toMatch(/could not be checked/i);
    const down = await checkStripeWebhook({ secret_key: 'sk_test_x' }, mine, { fetch: vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND'); }) });
    expect(down).toMatchObject({ state: 'unknown', blocks: false });
  });

  it('without a key there is nothing to ask with', async () => {
    expect(await checkStripeWebhook({ secret_key: '' }, mine, {})).toMatchObject({ state: 'unknown', blocks: false });
  });
});
