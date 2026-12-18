/**
 * Restoring into a different environment of the same tenant (spec 064 §7.3): what may be carried over when
 * someone asks for it, one item at a time. By default nothing that belongs to the source alone crosses.
 *
 *  - A webhook can be switched on, and can be given the signing secret it had.
 *  - A payment provider's keys can be copied one field at a time. The provider's own webhook signing secret
 *    never is: each environment has its own address at the provider, and so its own secret. The provider is
 *    not switched on by a restore. A key that does not fit the target (another mode, or a live key on a
 *    test-only installation) is refused.
 *  - Orders can be copied as marked copies: imported, in test mode, with no provider reference, so nothing can
 *    act on them (no status change, no fulfilment, no webhook, no refund).
 *  - Form submissions can be copied, with a notice that personal data was.
 *
 * Between tenants or installations none of this is offered (§7.4).
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { open, seal } from '../commerce/secret-box.js';
import { PROVIDER_FIELDS, isProvider, isTestOnly, validateValues } from '../commerce/credentials.js';
import type { LoomworkPackage } from './package.types.js';
import type { PersonalSection, SecretsSection } from './sensitive.js';

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown>;
const isObj = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const date = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
const json = (v: unknown) => (v ?? {}) as Prisma.InputJsonValue;
const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A stable name for a webhook in a package, to choose it by. */
export const webhookOptionId = (w: { name: string; url: string }) => createHash('sha256').update(`${w.url}\n${w.name}`).digest('hex').slice(0, 12);

/** A provider field that is the provider's own webhook signing secret (or id): never copied. */
const isProviderWebhookField = (field: string) => field.startsWith('webhook_');

const optInSchema = z
  .object({
    /** By webhook option id */
    webhooks: z.record(z.string().regex(/^[0-9a-f]{12}$/), z.object({ active: z.boolean().optional(), secret: z.boolean().optional() }).strict()).optional(),
    /** Provider -> the fields to copy */
    provider_keys: z.record(z.string().max(40), z.array(z.string().max(60)).max(20)).optional(),
    orders: z.literal('marked_copy').optional(),
    form_submissions: z.boolean().optional(),
  })
  .strict();
export type OptIn = z.infer<typeof optInSchema>;

/** The choices as sent, checked. Anything that is not a known choice is refused before a restore starts. */
export function parseOptIn(value: unknown): OptIn {
  if (value === undefined || value === null) return {};
  const parsed = optInSchema.safeParse(value);
  if (!parsed.success) {
    throw ApiError.validationError({ opt_in: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'opt_in'}: ${i.message}`) });
  }
  return parsed.data;
}

export interface CrossEnvironmentOptions {
  /** True when the package has encrypted sections and no password was given: keys, orders and submissions cannot be offered */
  needs_password: boolean;
  /** `in_use_by`: other environments of this tenant that call the same address now. While any does, the webhook cannot be switched on here. */
  webhooks: Array<{ id: string; name: string; url: string; was_active: boolean; has_secret: boolean; secret_in_backup: boolean; in_use_by: string[] }>;
  provider_keys: Array<{
    provider: string;
    mode: string;
    live: boolean;
    /** The fields that can be copied, each with the last characters of its value as stored for display */
    fields: Array<{ field: string; hint: string; /** Other environments of this tenant that use this same key now */ in_use_by: string[] }>;
    /** Fields the package has that are never copied */
    never: string[];
    /** Why none of this provider's keys can be copied here, when that is so */
    blocked: string | null;
  }>;
  orders: { count: number } | null;
  form_submissions: { count: number } | null;
}

function openValues(sealed: unknown): Record<string, string> | null {
  if (typeof sealed !== 'string' || !sealed) return null;
  try {
    const parsed = JSON.parse(open(sealed)) as unknown;
    return isObj(parsed) ? (Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string')) as Record<string, string>) : null;
  } catch {
    return null;
  }
}

/**
 * An address in the form it is compared by: the scheme and host in lower case, no default port, no fragment and
 * no trailing slash. Two spellings of one address are one address.
 */
export function normalizeAddress(url: string): string {
  try {
    const u = new URL(url.trim());
    u.hash = '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${path}${u.search}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, '');
  }
}

type Db = Pick<Tx, 'organization' | 'webhook' | 'commerceCredential'>;

/** The other environments of this environment's tenant. Another tenant's are never looked at, or named. */
async function siblingsOf(db: Db, organizationId: string): Promise<Array<{ id: string; name: string }>> {
  const me = await db.organization.findUnique({ where: { id: organizationId }, select: { tenantExternalId: true } });
  if (!me?.tenantExternalId) return [];
  return db.organization.findMany({ where: { tenantExternalId: me.tenantExternalId, NOT: { id: organizationId } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
}

/**
 * The addresses that other environments of the tenant call now (their switched-on webhooks), with who calls each.
 * A webhook switched on here for one of them would make two environments call one site: one of them the wrong one.
 */
export async function addressesInUse(db: Db, organizationId: string): Promise<Map<string, string[]>> {
  const siblings = await siblingsOf(db, organizationId);
  const inUse = new Map<string, string[]>();
  if (!siblings.length) return inUse;
  const names = new Map(siblings.map((s) => [s.id, s.name]));
  for (const w of await db.webhook.findMany({ where: { organizationId: { in: siblings.map((s) => s.id) }, isActive: true }, select: { url: true, organizationId: true } })) {
    const key = normalizeAddress(w.url);
    const who = names.get(w.organizationId)!;
    if (!inUse.get(key)?.includes(who)) inUse.set(key, [...(inUse.get(key) ?? []), who].sort());
  }
  return inUse;
}

/** Which other environments of the tenant hold the same value for a provider's field now: `provider:field:value` -> names. */
async function keysInUse(db: Db, organizationId: string): Promise<Map<string, string[]>> {
  const siblings = await siblingsOf(db, organizationId);
  const inUse = new Map<string, string[]>();
  if (!siblings.length) return inUse;
  const names = new Map(siblings.map((s) => [s.id, s.name]));
  for (const c of await db.commerceCredential.findMany({ where: { organizationId: { in: siblings.map((s) => s.id) }, sealed: { not: null } }, select: { provider: true, sealed: true, organizationId: true } })) {
    for (const [field, value] of Object.entries(openValues(c.sealed) ?? {})) {
      const key = `${c.provider}:${field}:${value}`;
      inUse.set(key, [...(inUse.get(key) ?? []), names.get(c.organizationId)!].sort());
    }
  }
  return inUse;
}

/** Everything that can be chosen for this package, for the preview. Never a secret or a person's data. */
export async function crossEnvironmentOptions(db: Db, organizationId: string, pkg: LoomworkPackage, sensitive: Record<string, unknown> | null, encrypted: string[]): Promise<CrossEnvironmentOptions> {
  const addresses = await addressesInUse(db, organizationId);
  const keys = await keysInUse(db, organizationId);
  const secrets = isObj(sensitive?.secrets) ? (sensitive!.secrets as unknown as SecretsSection) : null;
  const personal = isObj(sensitive?.personal) ? (sensitive!.personal as unknown as PersonalSection) : null;
  const haveSecret = new Set((secrets?.webhooks ?? []).map((w) => webhookOptionId(w)));
  const webhooks = (pkg.integrations?.webhooks ?? [])
    .filter((w) => typeof w?.url === 'string' && typeof w?.name === 'string')
    .map((w) => ({ id: webhookOptionId(w), name: w.name, url: w.url, was_active: w.is_active !== false, has_secret: w.has_secret === true, secret_in_backup: haveSecret.has(webhookOptionId(w)), in_use_by: addresses.get(normalizeAddress(w.url)) ?? [] }));

  const provider_keys = (secrets?.payment_providers ?? []).flatMap((p) => {
    if (!isProvider(p?.provider)) return [];
    const values = openValues(p.sealed);
    const hints = isObj(p.hints) ? p.hints : {};
    const all = PROVIDER_FIELDS[p.provider].fields.filter((f) => values?.[f]);
    const live = p.mode === 'live';
    return [{
      provider: p.provider,
      mode: live ? 'live' : 'test',
      live,
      fields: all.filter((f) => !isProviderWebhookField(f)).map((field) => ({ field, hint: typeof hints[field] === 'string' ? (hints[field] as string) : '', in_use_by: keys.get(`${p.provider}:${field}:${values![field]}`) ?? [] })),
      never: all.filter(isProviderWebhookField),
      blocked: !values
        ? 'These keys cannot be read by this installation.'
        : live && isTestOnly()
          ? 'This installation is test-only: live keys are refused.'
          : null,
    }];
  });

  return {
    needs_password: encrypted.length > 0 && !sensitive,
    webhooks,
    provider_keys,
    orders: personal ? { count: rows(personal.orders).length } : null,
    form_submissions: personal ? { count: rows(personal.form_submissions).length } : null,
  };
}

/** Copy the chosen fields of the chosen providers' keys. Returns what was copied, as `provider:field`. */
export async function copyProviderKeys(tx: Tx, organizationId: string, optIn: OptIn, secrets: SecretsSection | null, toFinish: string[]): Promise<string[]> {
  const copied: string[] = [];
  for (const [provider, wanted] of Object.entries(optIn.provider_keys ?? {})) {
    if (!wanted.length) continue;
    const stored = (secrets?.payment_providers ?? []).find((p) => p?.provider === provider);
    if (!isProvider(provider) || !stored) {
      toFinish.push(`Keys of ${provider} were asked for but are not in this package${secrets ? '' : ' (or the password was not given)'}. Nothing was copied.`);
      continue;
    }
    const values = openValues(stored.sealed);
    if (!values) {
      toFinish.push(`The stored keys of ${provider} cannot be read by this installation. Enter this environment's keys under Settings → Commerce.`);
      continue;
    }
    if (wanted.some(isProviderWebhookField)) {
      toFinish.push(`${provider}: the provider's webhook signing secret is never copied. Register this environment's own webhook address at ${provider} and enter the secret it gives you under Settings → Commerce.`);
    }
    const fields = wanted.filter((f) => !isProviderWebhookField(f) && PROVIDER_FIELDS[provider].fields.includes(f) && values[f]);
    if (!fields.length) continue;

    const mine = await tx.commerceCredential.findUnique({ where: { organizationId_provider: { organizationId, provider } } });
    const merged = { ...(mine ? (openValues(mine.sealed) ?? {}) : {}) };
    const hints = { ...((isObj(mine?.hints) ? mine!.hints : {}) as Record<string, unknown>) };
    const from = isObj(stored.hints) ? stored.hints : {};
    for (const f of fields) {
      merged[f] = values[f]!;
      hints[f] = typeof from[f] === 'string' ? from[f] : '';
    }
    // The target's mode decides, where it has one: a key for the other mode does not fit
    const mode = (mine ? mine.mode : stored.mode) === 'live' ? 'live' : 'test';
    try {
      validateValues(provider, mode, merged);
    } catch (e) {
      const errors = e instanceof ApiError && isObj(e.details) && isObj(e.details.errors) ? Object.values(e.details.errors).flat().filter((x): x is string => typeof x === 'string') : [];
      const why = errors.join(' ') || (e instanceof ApiError && e.message !== 'Validation failed' ? e.message : '');
      toFinish.push(`${provider}: ${fields.join(', ')} was not copied: ${why || 'it does not fit this environment'}`);
      continue;
    }
    const data = { sealed: seal(JSON.stringify(merged)), hints: hints as Prisma.InputJsonValue };
    if (mine) await tx.commerceCredential.update({ where: { id: mine.id }, data });
    else await tx.commerceCredential.create({ data: { organizationId, provider, mode, enabled: false, ...data } });
    copied.push(...fields.map((f) => `${provider}:${f}`));
    if (!mine?.enabled) toFinish.push(`${provider} is switched off here. Check its keys and webhook address under Settings → Commerce, then switch it on.`);
  }
  return copied;
}

/** Copy orders as marked copies (see the top of this file). Returns the line for the report. */
export async function copyOrdersMarked(tx: Tx, organizationId: string, personal: PersonalSection, sourceSlug: string): Promise<string> {
  const orders = rows(personal?.orders).filter((o) => str(o.id) && str(o.provider) && str(o.currency));
  const existing = new Set(
    (await tx.order.findMany({ where: { organizationId, providerData: { path: ['imported'], equals: true } }, select: { providerData: true } }))
      .map((o) => (isObj(o.providerData) && isObj(o.providerData.imported_from) ? o.providerData.imported_from.order_id : null))
      .filter((id): id is string => typeof id === 'string')
  );
  let copied = 0;
  let already = 0;
  for (const o of orders) {
    if (existing.has(o.id as string)) {
      already++;
      continue;
    }
    const created = await tx.order.create({
      data: {
        organizationId,
        // No shopper holds a token for a copy, and no provider event can find it
        tokenHash: `imported:${randomBytes(24).toString('hex')}`,
        provider: o.provider as string,
        providerRef: null,
        providerData: {
          imported: true,
          imported_at: new Date().toISOString(),
          imported_from: { order_id: o.id as string, provider_ref: str(o.providerRef), environment: sourceSlug, test_mode: o.testMode !== false },
        },
        status: str(o.status) ?? 'pending', fulfillmentStatus: str(o.fulfillmentStatus) ?? 'unfulfilled', currency: o.currency as string,
        subtotal: int(o.subtotal), tax: int(o.tax), shipping: int(o.shipping), total: int(o.total), email: str(o.email), name: str(o.name),
        ...(isObj(o.shippingAddress) && { shippingAddress: o.shippingAddress as Prisma.InputJsonValue }),
        lines: (Array.isArray(o.lines) ? o.lines : []) as Prisma.InputJsonValue, notes: str(o.notes), testMode: true, paidAt: date(o.paidAt),
        ...(date(o.createdAt) && { createdAt: date(o.createdAt)! }),
      },
    });
    const events = rows(o.events).filter((e) => str(e.type) && str(e.actor));
    await tx.orderEvent.createMany({
      data: [
        ...events.map((e) => ({ orderId: created.id, type: e.type as string, actor: e.actor as string, data: json(e.data), ...(date(e.createdAt) && { createdAt: date(e.createdAt)! }) })),
        { orderId: created.id, type: 'imported', actor: 'system', data: { from: sourceSlug, order_id: o.id as string } },
      ],
    });
    copied++;
  }
  return `${n(copied, 'order')} copied as ${copied === 1 ? 'an imported test order' : 'imported test orders'} that nothing can act on${already ? `; ${already} already copied` : ''}.`;
}

/** Copy form submissions, attached to the form of the same key here. Returns the count copied and the report line. */
export async function copySubmissions(tx: Tx, organizationId: string, personal: PersonalSection, sourceSlug: string): Promise<{ copied: number; detail: string }> {
  const submissions = rows(personal?.form_submissions).filter((s) => str(s.id) && str(s.form));
  const forms = new Map((await tx.form.findMany({ where: { organizationId }, select: { id: true, key: true } })).map((f) => [f.key, f.id]));
  const existing = new Set(
    (await tx.formSubmission.findMany({ where: { organizationId, meta: { path: ['imported_from', 'environment'], equals: sourceSlug } }, select: { meta: true } }))
      .map((s) => (isObj(s.meta) && isObj(s.meta.imported_from) ? s.meta.imported_from.id : null))
      .filter((id): id is string => typeof id === 'string')
  );
  let copied = 0;
  let already = 0;
  for (const s of submissions) {
    if (existing.has(s.id as string)) {
      already++;
      continue;
    }
    const formId = str(s.form_key) ? forms.get(s.form_key as string) : undefined;
    const created = await tx.formSubmission.create({
      data: {
        organizationId, form: s.form as string, ...(formId && { formId }), name: str(s.name), email: str(s.email), message: str(s.message) ?? '',
        fields: json(s.fields), pageUrl: str(s.pageUrl), userAgent: str(s.userAgent),
        // Already handled where it came from: a copy sends no notification
        notifiedAt: date(s.notifiedAt) ?? new Date(),
        ...(typeof s.version === 'number' && { version: int(s.version) }), answers: json(s.answers), ...(typeof s.score === 'number' && { score: s.score }),
        hidden: json(s.hidden), meta: { ...(isObj(s.meta) ? s.meta : {}), imported_from: { id: s.id as string, environment: sourceSlug } } as Prisma.InputJsonValue,
        ending: str(s.ending), status: str(s.status) ?? 'new', disposition: str(s.disposition), assignee: str(s.assignee),
        tags: Array.isArray(s.tags) ? s.tags.filter((t): t is string => typeof t === 'string') : [], dueAt: date(s.dueAt), spam: s.spam === true, spamReason: str(s.spamReason),
        starred: s.starred === true, read: s.read === true, partial: s.partial === true, pipeline: json(s.pipeline),
        ...(date(s.createdAt) && { createdAt: date(s.createdAt)! }),
      },
    });
    const events = rows(s.events).filter((e) => str(e.type) && str(e.actor));
    if (events.length) {
      await tx.formSubmissionEvent.createMany({
        data: events.map((e) => ({ submissionId: created.id, type: e.type as string, actor: e.actor as string, data: json(e.data), ...(date(e.createdAt) && { createdAt: date(e.createdAt)! }) })),
      });
    }
    copied++;
  }
  return { copied, detail: `${n(copied, 'form submission')} copied${already ? `; ${already} already copied` : ''}.` };
}
