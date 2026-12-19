/**
 * Payment provider settings per environment (spec 057). Values are write-only: sealed with AES-256-GCM
 * (COMMERCE_SECRET_KEY), never returned (only "set" and the last 4 characters), never logged or audited by value.
 * COMMERCE_TEST_ONLY=true refuses live modes and live credentials, so a demo can never take real money.
 */
import { createPrivateKey } from 'node:crypto';
import type { CommerceCredential, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { open, seal } from './secret-box.js';
import { PROVIDERS, type Mode, type Provider } from './providers/http.js';
import { stripeKeyMode } from './providers/stripe.js';
import { amazonKeyMode } from './providers/amazon-pay.js';
import { SHOPIFY_DOMAIN_RE } from './providers/shopify.js';

export const PROVIDER_FIELDS: Record<Provider, { fields: string[]; required: string[] }> = {
  stripe: { fields: ['secret_key', 'webhook_secret'], required: ['secret_key', 'webhook_secret'] },
  paypal: { fields: ['client_id', 'client_secret', 'webhook_id'], required: ['client_id', 'client_secret', 'webhook_id'] },
  shopify: { fields: ['store_domain', 'storefront_access_token', 'webhook_secret'], required: ['store_domain', 'storefront_access_token', 'webhook_secret'] },
  amazon_pay: { fields: ['merchant_id', 'public_key_id', 'private_key', 'store_id', 'region'], required: ['merchant_id', 'public_key_id', 'private_key', 'store_id'] },
};

/** Provider webhook path segment (the URL uses amazon-pay). */
export const WEBHOOK_SLUG: Record<Provider, string> = { stripe: 'stripe', paypal: 'paypal', shopify: 'shopify', amazon_pay: 'amazon-pay' };
export const providerFromSlug = (slug: string): Provider | null => (Object.entries(WEBHOOK_SLUG).find(([, s]) => s === slug)?.[0] as Provider | undefined) ?? null;

/** The events to subscribe to in each provider's dashboard. */
export const WEBHOOK_EVENTS: Record<Provider, string[]> = {
  stripe: ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired', 'charge.refunded'],
  paypal: ['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED', 'CHECKOUT.ORDER.VOIDED'],
  shopify: ['orders/create', 'orders/paid', 'orders/updated', 'orders/cancelled'],
  amazon_pay: ['IPN (all charge and refund state changes)'],
};

export const isTestOnly = (env: NodeJS.ProcessEnv = process.env) => env.COMMERCE_TEST_ONLY === 'true' || env.COMMERCE_TEST_ONLY === '1';

export const isProvider = (p: unknown): p is Provider => typeof p === 'string' && (PROVIDERS as readonly string[]).includes(p);

export interface ProviderConfig {
  provider: Provider;
  enabled: boolean;
  mode: Mode;
  values: Record<string, string>;
}

function readValues(row: Pick<CommerceCredential, 'sealed'>): Record<string, string> {
  if (!row.sealed) return {};
  try {
    const v = JSON.parse(open(row.sealed)) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

const configured = (provider: Provider, values: Record<string, string>) => PROVIDER_FIELDS[provider].required.every((f) => !!values[f]);

/** Why a stored configuration can't take payments right now (test-only guard, incomplete), or null. */
export function blockedReason(cfg: ProviderConfig, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!configured(cfg.provider, cfg.values)) return 'not configured';
  if (isTestOnly(env)) {
    if (cfg.mode === 'live') return 'live mode is refused (COMMERCE_TEST_ONLY)';
    if (cfg.provider === 'stripe' && stripeKeyMode(cfg.values.secret_key ?? '') === 'live') return 'live key is refused (COMMERCE_TEST_ONLY)';
    if (cfg.provider === 'amazon_pay' && amazonKeyMode(cfg.values.public_key_id ?? '') === 'live') return 'live key is refused (COMMERCE_TEST_ONLY)';
  }
  return null;
}

/** The environment's enabled providers that can take payments now. */
export async function enabledProviders(organizationId: string): Promise<ProviderConfig[]> {
  const rows = await prisma.commerceCredential.findMany({ where: { organizationId, enabled: true } });
  return rows
    .filter((r) => isProvider(r.provider))
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the compiler needs it; the rule misjudges this expression
    .map((r) => ({ provider: r.provider as Provider, enabled: r.enabled, mode: (r.mode === 'live' ? 'live' : 'test') as Mode, values: readValues(r) }))
    .filter((c) => !blockedReason(c))
    .sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider));
}

export async function providerConfig(organizationId: string, provider: Provider): Promise<ProviderConfig | null> {
  const row = await prisma.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } } });
  if (!row) return null;
  return { provider, enabled: row.enabled, mode: row.mode === 'live' ? 'live' : 'test', values: readValues(row) };
}

/** Admin view: never values, only whether each is set and its last 4 characters. */
export function settingsView(provider: Provider, row: CommerceCredential | null, webhookBase: string, organizationId: string) {
  const values = row ? readValues(row) : {};
  const hints = (row?.hints ?? {}) as Record<string, string>;
  const cfg: ProviderConfig = { provider, enabled: row?.enabled ?? false, mode: row?.mode === 'live' ? 'live' : 'test', values };
  const lastTest = row?.lastTest && typeof row.lastTest === 'object' ? (row.lastTest as { ok?: boolean; message?: string; at?: string }) : null;
  return {
    provider,
    enabled: cfg.enabled,
    mode: cfg.mode,
    configured: configured(provider, values),
    blocked_reason: row?.enabled ? blockedReason(cfg) : null,
    credentials: Object.fromEntries(
      PROVIDER_FIELDS[provider].fields.map((f) => [f, { set: !!values[f], last4: values[f] ? (hints[f] || null) : null, required: PROVIDER_FIELDS[provider].required.includes(f) }])
    ),
    webhook_url: `${webhookBase.replace(/\/$/, '')}/v2/commerce/webhooks/${WEBHOOK_SLUG[provider]}/${organizationId}`,
    webhook_events: WEBHOOK_EVENTS[provider],
    last_test: lastTest && lastTest.at ? { ok: !!lastTest.ok, message: String(lastTest.message ?? ''), at: lastTest.at ?? null } : null,
    /** The last check of whether the provider has this environment's webhook address (spec 064 §7.3) */
    webhook_check: (lastTest as { webhook?: unknown } | null)?.webhook ?? null,
    updated_at: row?.updatedAt.toISOString() ?? null,
  };
}

export async function getProviderView(organizationId: string, provider: Provider, webhookBase: string) {
  const row = await prisma.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } } });
  return settingsView(provider, row, webhookBase, organizationId);
}

export async function recordTest(organizationId: string, provider: Provider, result: { ok: boolean; message: string }) {
  // The last webhook address check is kept beside it (see webhook-check.ts)
  const row = await prisma.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } }, select: { lastTest: true } });
  const webhook = row?.lastTest && typeof row.lastTest === 'object' && !Array.isArray(row.lastTest) ? (row.lastTest as Record<string, unknown>).webhook : undefined;
  await prisma.commerceCredential.updateMany({
    where: { organizationId, provider },
    data: { lastTest: { ok: result.ok, message: result.message.slice(0, 500), at: new Date().toISOString(), ...(webhook !== undefined && { webhook: webhook as Prisma.InputJsonValue }) } },
  });
}

export async function getSettings(organizationId: string, webhookBase: string, catalog: { installed: boolean; missing: string[] }) {
  const rows = await prisma.commerceCredential.findMany({ where: { organizationId } });
  return {
    test_only: isTestOnly(),
    catalog,
    providers: PROVIDERS.map((p) => settingsView(p, rows.find((r) => r.provider === p) ?? null, webhookBase, organizationId)),
  };
}

const updateSchema = z
  .object({
    enabled: z.boolean().optional(),
    mode: z.enum(['test', 'live']).optional(),
    credentials: z.record(z.string(), z.union([z.string().max(10_000), z.null()])).optional(),
  })
  .strict();

const fail = (field: string, message: string) => ApiError.validationError({ [field]: [message] });
const testOnlyError = (message: string) => new ApiError({ status: 422, code: 'COMMERCE_TEST_ONLY', message });

/** Validate a provider's values for a mode (and the test-only guard). Throws 422. */
export function validateValues(provider: Provider, mode: Mode, values: Record<string, string>, env: NodeJS.ProcessEnv = process.env): void {
  const testOnly = isTestOnly(env);
  if (testOnly && mode === 'live') throw testOnlyError('This installation is test-only (COMMERCE_TEST_ONLY): live mode is refused.');
  if (provider === 'stripe') {
    if (values.secret_key) {
      const keyMode = stripeKeyMode(values.secret_key);
      if (!keyMode) throw fail('credentials.secret_key', 'A Stripe secret key starts with sk_test_, sk_live_, rk_test_ or rk_live_.');
      if (testOnly && keyMode === 'live') throw testOnlyError('This installation is test-only (COMMERCE_TEST_ONLY): live Stripe keys are refused.');
      if (keyMode !== mode) throw fail('credentials.secret_key', `This is a ${keyMode} key but the mode is ${mode}.`);
    }
    if (values.webhook_secret && !values.webhook_secret.startsWith('whsec_')) throw fail('credentials.webhook_secret', 'A Stripe webhook signing secret starts with whsec_.');
  }
  if (provider === 'shopify' && values.store_domain && !SHOPIFY_DOMAIN_RE.test(values.store_domain)) {
    throw fail('credentials.store_domain', 'Use the store\'s <name>.myshopify.com domain.');
  }
  if (provider === 'amazon_pay') {
    if (values.public_key_id) {
      const keyMode = amazonKeyMode(values.public_key_id);
      if (testOnly && keyMode === 'live') throw testOnlyError('This installation is test-only (COMMERCE_TEST_ONLY): live Amazon Pay keys are refused.');
      if (keyMode && keyMode !== mode) throw fail('credentials.public_key_id', `This is a ${keyMode === 'test' ? 'sandbox' : 'live'} key but the mode is ${mode}.`);
    }
    if (values.region && !['na', 'eu', 'jp'].includes(values.region)) throw fail('credentials.region', 'Region is na, eu or jp.');
    if (values.private_key) {
      try {
        createPrivateKey(values.private_key);
      } catch {
        throw fail('credentials.private_key', 'The private key is not a valid PEM private key.');
      }
    }
  }
}

const hintOf = (v: string) => (v.length > 8 ? v.trim().slice(-4) : '');

export async function updateSettings(
  organizationId: string,
  provider: Provider,
  body: unknown,
  /** Called when the provider is being switched on, with the values it will have. Throw to refuse. */
  beforeEnable?: (values: Record<string, string>, mode: Mode) => Promise<void>
) {
  const parsed = updateSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const errors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const input = parsed.data;
  const row = await prisma.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } } });
  const values = row ? readValues(row) : {};
  const hints = { ...((row?.hints ?? {}) as Record<string, string>) };
  for (const [k, v] of Object.entries(input.credentials ?? {})) {
    if (!PROVIDER_FIELDS[provider].fields.includes(k)) throw fail(`credentials.${k}`, `Unknown field for ${provider}`);
    const value = typeof v === 'string' ? v.trim() : '';
    if (value) {
      values[k] = k === 'private_key' ? `${value}\n` : value;
      hints[k] = k === 'private_key' ? '' : hintOf(value);
    } else {
      delete values[k];
      delete hints[k];
    }
  }
  const mode: Mode = input.mode ?? (row?.mode === 'live' ? 'live' : 'test');
  validateValues(provider, mode, values);
  const enabled = input.enabled ?? row?.enabled ?? false;
  if (enabled && !configured(provider, values)) {
    const missing = PROVIDER_FIELDS[provider].required.filter((f) => !values[f]);
    throw ApiError.validationError({ enabled: [`Set ${missing.join(', ')} before enabling ${provider}.`] });
  }
  if (enabled && !row?.enabled && beforeEnable) await beforeEnable(values, mode);
  const data = { enabled, mode, sealed: Object.keys(values).length ? seal(JSON.stringify(values)) : null, hints };
  const saved = await prisma.commerceCredential.upsert({
    where: { organizationId_provider: { organizationId, provider } },
    create: { organizationId, provider, ...data },
    update: data,
  });
  return { row: saved, changedFields: Object.keys(input.credentials ?? {}) };
}

export async function clearSettings(organizationId: string, provider: Provider) {
  await prisma.commerceCredential.deleteMany({ where: { organizationId, provider } });
}
