/**
 * Whether a payment provider has this environment's webhook address registered (spec 064 §7.3).
 *
 * Every environment has its own address at the provider (it ends in the environment's id) and its own signing
 * secret. Checkout only needs the key, so an environment with a key and no registered address takes payments and
 * never hears that they were paid. That is exactly the state a key copied from another environment arrives in:
 * the provider knows the other environment's address, not this one's.
 *
 * Stripe can be asked (it lists its webhook endpoints). The other providers cannot be asked the same way yet.
 */
import { prisma } from '../../shared/database/client.js';
import { call, ProviderError, type FetchFn, type Provider } from './providers/http.js';
import { STRIPE_API } from './providers/stripe.js';
import { WEBHOOK_EVENTS, WEBHOOK_SLUG, providerConfig } from './credentials.js';

export type WebhookCheckState = 'registered' | 'missing_events' | 'disabled' | 'not_registered' | 'other_environment' | 'unknown' | 'unsupported';

export interface WebhookCheck {
  provider: Provider;
  state: WebhookCheckState;
  /** True when the provider must not be switched on in this state */
  blocks: boolean;
  /** One or two sentences for a person: what is wrong and what to do */
  message: string;
  /** This environment's address at the provider */
  address: string;
  missing_events: string[];
  /** Addresses of other Loomwork environments the provider has registered */
  other_addresses: string[];
  checked_at: string;
}

export interface StripeEndpoint {
  url: string;
  status: string;
  enabled_events: string[];
}

/** The address a provider calls for an environment. */
export const webhookAddress = (webhookBase: string, provider: Provider, organizationId: string) =>
  `${webhookBase.replace(/\/$/, '')}/v2/commerce/webhooks/${WEBHOOK_SLUG[provider]}/${organizationId}`;

function normalize(url: string): string {
  try {
    const u = new URL(url.trim());
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, '');
  }
}

const result = (address: string, state: WebhookCheckState, message: string, extra: Partial<WebhookCheck> = {}): WebhookCheck => ({
  provider: 'stripe',
  state,
  blocks: state === 'not_registered' || state === 'other_environment' || state === 'disabled',
  message,
  address,
  missing_events: [],
  other_addresses: [],
  checked_at: new Date().toISOString(),
  ...extra,
});

const HOW = (address: string) =>
  `In Stripe, under Developers → Webhooks, add an endpoint for ${address} with the events listed in Settings → Commerce, then enter the signing secret Stripe shows for it.`;

/** What a list of Stripe webhook endpoints means for this environment's address. */
export function classifyStripeEndpoints(address: string, endpoints: StripeEndpoint[]): WebhookCheck {
  const want = normalize(address);
  const own = endpoints.filter((e) => typeof e?.url === 'string' && normalize(e.url) === want);
  const active = own.find((e) => e.status !== 'disabled');
  if (active) {
    const events = Array.isArray(active.enabled_events) ? active.enabled_events : [];
    const missing = events.includes('*') ? [] : WEBHOOK_EVENTS.stripe.filter((e) => !events.includes(e));
    if (missing.length) {
      return result(address, 'missing_events', `Stripe has this environment's webhook address, but it is not sent ${missing.join(', ')}. Add ${missing.length === 1 ? 'that event' : 'those events'} to the endpoint in Stripe, or orders will miss those changes.`, { missing_events: missing });
    }
    return result(address, 'registered', 'Stripe has this environment\'s webhook address, with every event it needs.');
  }
  if (own.length) {
    return result(address, 'disabled', `Stripe has this environment's webhook address, but the endpoint is switched off there. Switch it on in Stripe, under Developers → Webhooks.`);
  }
  // Another Loomwork environment's address: the same path, another environment's id
  const marker = `/v2/commerce/webhooks/${WEBHOOK_SLUG.stripe}/`;
  const others = endpoints.filter((e) => typeof e?.url === 'string' && e.url.includes(marker)).map((e) => e.url);
  if (others.length) {
    return result(
      address,
      'other_environment',
      `This Stripe account sends its events to another environment (${others.join(', ')}), not to this one. Payments taken here would never be marked as paid. ${HOW(address)}`,
      { other_addresses: others }
    );
  }
  return result(address, 'not_registered', `Stripe does not have this environment's webhook address, so payments taken here would never be marked as paid. ${HOW(address)}`);
}

/** Ask Stripe for its webhook endpoints with the environment's key. Never throws: what cannot be checked is `unknown`. */
export async function checkStripeWebhook(creds: { secret_key?: string }, address: string, opts: { fetch?: FetchFn | undefined } = {}): Promise<WebhookCheck> {
  const unknown = (why: string) => result(address, 'unknown', `The webhook address could not be checked at Stripe: ${why}. Check by hand that Stripe has an endpoint for ${address}.`);
  if (!creds.secret_key) return unknown('there is no key to ask with');
  try {
    const r = await call<{ data?: StripeEndpoint[] }>('stripe', `${STRIPE_API}/v1/webhook_endpoints?limit=100`, { headers: { authorization: `Bearer ${creds.secret_key}` } }, { ...opts, timeoutMs: 10_000 });
    if (!r.ok) return unknown(r.status === 401 ? 'Stripe refused the key' : r.status === 403 ? 'this key may not read webhook endpoints (a restricted key)' : `Stripe answered ${r.status}`);
    return classifyStripeEndpoints(address, Array.isArray(r.body?.data) ? r.body.data : []);
  } catch (e) {
    return unknown(e instanceof ProviderError ? 'Stripe could not be reached' : 'the check failed');
  }
}

let testFetch: FetchFn | undefined;
/** Tests: answer for the provider instead of the network. */
export function setWebhookCheckFetch(fetch: FetchFn | undefined): void {
  testFetch = fetch;
}

/** Check a provider's webhook address for an environment, with the keys it has stored (or the ones given). */
export async function checkProviderWebhook(organizationId: string, provider: Provider, webhookBase: string, values?: Record<string, string>): Promise<WebhookCheck> {
  const address = webhookAddress(webhookBase, provider, organizationId);
  if (provider !== 'stripe') {
    return { ...result(address, 'unsupported', `Loomwork cannot ask this provider which webhook addresses it has. Check by hand that it has ${address}.`), provider };
  }
  // Tests never reach the network unless they answer for it themselves
  if (process.env.NODE_ENV === 'test' && !testFetch) return result(address, 'unknown', 'Not checked in tests.');
  const creds = values ?? (await providerConfig(organizationId, provider))?.values ?? {};
  return checkStripeWebhook(creds, address, { fetch: testFetch });
}

/** Keep the last check with the provider's settings, so the Admin can show it. */
export async function recordWebhookCheck(organizationId: string, provider: Provider, check: WebhookCheck): Promise<void> {
  const row = await prisma.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } }, select: { id: true, lastTest: true } });
  if (!row) return;
  const last = row.lastTest && typeof row.lastTest === 'object' && !Array.isArray(row.lastTest) ? (row.lastTest as Record<string, unknown>) : {};
  const { provider: _p, ...kept } = check;
  await prisma.commerceCredential.update({ where: { id: row.id }, data: { lastTest: { ...last, webhook: kept } } });
}
