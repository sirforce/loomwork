/**
 * The two package sections that are only ever written encrypted (spec 064 §3, §5):
 *
 *  - `personal`: orders with their timelines, form submissions with their timelines, and form statistics
 *  - `secrets`: outgoing webhooks' signing secrets and payment providers' stored keys
 *
 * Provider keys are stored as this installation sealed them (commerce/secret-box): the backup password protects
 * the file, and the installation's own key still protects the keys inside it. Another installation cannot open
 * them, by design.
 *
 * Both are restored only by a Replace restore into the environment they came from. Rows are written straight to
 * the database: a restore sends no email, fires no webhook and charges nothing.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { open } from '../commerce/secret-box.js';

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown>;
const isObj = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const date = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
const json = (v: unknown) => (v ?? {}) as Prisma.InputJsonValue;
const int = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback);

export interface PersonalSection {
  orders: Row[];
  form_submissions: Row[];
  form_stats: Row[];
}

export interface SecretsSection {
  webhooks: Array<{ name: string; url: string; secret: string }>;
  payment_providers: Array<{ provider: string; mode: string; enabled: boolean; sealed: string; hints: unknown }>;
}

// ---------------------------------------------------------------- export

export async function exportPersonal(organizationId: string): Promise<PersonalSection> {
  const [orders, submissions, stats] = await Promise.all([
    prisma.order.findMany({ where: { organizationId }, include: { events: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'asc' } }),
    prisma.formSubmission.findMany({
      where: { organizationId },
      include: { events: { orderBy: { createdAt: 'asc' } }, formRef: { select: { key: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.formStat.findMany({ where: { form: { organizationId } }, include: { form: { select: { key: true } } }, orderBy: [{ formId: 'asc' }, { day: 'asc' }] }),
  ]);
  // Through JSON, so dates are text, as they will be when the package is read back
  return JSON.parse(JSON.stringify({
    orders: orders.map(({ organizationId: _o, events, ...o }) => ({ ...o, events: events.map(({ orderId: _id, ...e }) => e) })),
    form_submissions: submissions.map(({ organizationId: _o, formId: _f, formRef, events, ...s }) => ({
      ...s, form_key: formRef?.key ?? null, events: events.map(({ submissionId: _id, ...e }) => e),
    })),
    form_stats: stats.map((s) => ({ form_key: s.form.key, day: s.day, views: s.views, starts: s.starts, submissions: s.submissions })),
  })) as PersonalSection;
}

export async function exportSecrets(organizationId: string): Promise<SecretsSection> {
  const [webhooks, providers] = await Promise.all([
    prisma.webhook.findMany({ where: { organizationId, secret: { not: null } }, orderBy: [{ name: 'asc' }, { url: 'asc' }] }),
    prisma.commerceCredential.findMany({ where: { organizationId, sealed: { not: null } }, orderBy: { provider: 'asc' } }),
  ]);
  return {
    webhooks: webhooks.filter((w) => w.secret).map((w) => ({ name: w.name, url: w.url, secret: w.secret! })),
    payment_providers: providers.map((p) => ({ provider: p.provider, mode: p.mode, enabled: p.enabled, sealed: p.sealed!, hints: p.hints ?? {} })),
  };
}

// ---------------------------------------------------------------- restore

/** Replace the environment's orders, form submissions and form statistics with the section's. */
export async function restorePersonal(tx: Tx, organizationId: string, section: PersonalSection): Promise<string> {
  const orders = rows(section?.orders).filter((o) => str(o.id) && str(o.tokenHash) && str(o.provider) && str(o.currency));
  await tx.order.deleteMany({ where: { organizationId } });
  let orderEvents = 0;
  for (const o of orders) {
    await tx.order.create({
      data: {
        id: o.id as string, organizationId, tokenHash: o.tokenHash as string, provider: o.provider as string, providerRef: str(o.providerRef),
        providerData: json(o.providerData), status: str(o.status) ?? 'pending', fulfillmentStatus: str(o.fulfillmentStatus) ?? 'unfulfilled',
        currency: o.currency as string, subtotal: int(o.subtotal), tax: int(o.tax), shipping: int(o.shipping), total: int(o.total),
        email: str(o.email), name: str(o.name), ...(isObj(o.shippingAddress) && { shippingAddress: o.shippingAddress as Prisma.InputJsonValue }),
        lines: (Array.isArray(o.lines) ? o.lines : []) as Prisma.InputJsonValue, notes: str(o.notes), testMode: o.testMode !== false,
        successUrl: str(o.successUrl), cancelUrl: str(o.cancelUrl), paidAt: date(o.paidAt),
        ...(date(o.createdAt) && { createdAt: date(o.createdAt)! }), ...(date(o.updatedAt) && { updatedAt: date(o.updatedAt)! }),
      },
    });
    const events = rows(o.events).filter((e) => str(e.type) && str(e.actor));
    if (events.length) {
      await tx.orderEvent.createMany({
        data: events.map((e) => ({ orderId: o.id as string, type: e.type as string, actor: e.actor as string, data: json(e.data), ...(date(e.createdAt) && { createdAt: date(e.createdAt)! }) })),
      });
      orderEvents += events.length;
    }
  }

  const forms = new Map((await tx.form.findMany({ where: { organizationId }, select: { id: true, key: true } })).map((f) => [f.key, f.id]));
  const submissions = rows(section?.form_submissions).filter((s) => str(s.id) && str(s.form));
  await tx.formSubmission.deleteMany({ where: { organizationId } });
  for (const s of submissions) {
    const formId = str(s.form_key) ? forms.get(s.form_key as string) : undefined;
    await tx.formSubmission.create({
      data: {
        id: s.id as string, organizationId, form: s.form as string, ...(formId && { formId }), name: str(s.name), email: str(s.email), message: str(s.message) ?? '',
        fields: json(s.fields), pageUrl: str(s.pageUrl), userAgent: str(s.userAgent), notifiedAt: date(s.notifiedAt), notifyError: str(s.notifyError),
        ...(typeof s.version === 'number' && { version: int(s.version) }), answers: json(s.answers), ...(typeof s.score === 'number' && { score: s.score }),
        hidden: json(s.hidden), meta: json(s.meta), ending: str(s.ending), status: str(s.status) ?? 'new', disposition: str(s.disposition), assignee: str(s.assignee),
        tags: Array.isArray(s.tags) ? s.tags.filter((t): t is string => typeof t === 'string') : [], dueAt: date(s.dueAt), spam: s.spam === true, spamReason: str(s.spamReason),
        starred: s.starred === true, read: s.read === true, partial: s.partial === true, pipeline: json(s.pipeline),
        ...(date(s.createdAt) && { createdAt: date(s.createdAt)! }), ...(date(s.updatedAt) && { updatedAt: date(s.updatedAt)! }),
      },
    });
    const events = rows(s.events).filter((e) => str(e.type) && str(e.actor));
    if (events.length) {
      await tx.formSubmissionEvent.createMany({
        data: events.map((e) => ({ submissionId: s.id as string, type: e.type as string, actor: e.actor as string, data: json(e.data), ...(date(e.createdAt) && { createdAt: date(e.createdAt)! }) })),
      });
    }
  }

  await tx.formStat.deleteMany({ where: { form: { organizationId } } });
  const stats = rows(section?.form_stats).flatMap((s) => {
    const formId = str(s.form_key) ? forms.get(s.form_key as string) : undefined;
    const day = date(s.day);
    return formId && day ? [{ formId, day, views: int(s.views), starts: int(s.starts), submissions: int(s.submissions) }] : [];
  });
  if (stats.length) await tx.formStat.createMany({ data: stats, skipDuplicates: true });

  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  return `${n(orders.length, 'order')} (${n(orderEvents, 'timeline entry', 'timeline entries')}), ${n(submissions.length, 'form submission')}, form statistics. No email was sent and nothing was charged.`;
}

/** Whether this installation can open keys it finds in a package. */
export function canOpenSealed(sealed: unknown): boolean {
  if (typeof sealed !== 'string' || sealed === '') return false;
  try {
    open(sealed);
    return true;
  } catch {
    return false;
  }
}
