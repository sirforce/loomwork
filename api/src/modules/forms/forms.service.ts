/**
 * Form submissions (spec 052): store, then notify by email through Resend.
 */
import { prisma } from '../../shared/database/client.js';
import { sendEmail } from './resend.js';
import { recordAuditEvent } from '../../shared/audit/writer.js';
import type { SubmissionInput } from './forms.schemas.js';
import { beforeSubmissionCreate, refusalForVisitor } from './hooks.js';
import { HookRefusedError } from '../../shared/hooks/runner.js';

export interface FormsEnv {
  resendApiKey?: string | undefined;
  from?: string | undefined;
  notifyTo?: string | undefined;
}

export function formsEnv(env: NodeJS.ProcessEnv = process.env): FormsEnv {
  return {
    resendApiKey: env.RESEND_API_KEY || undefined,
    from: env.FORMS_FROM || undefined,
    notifyTo: env.FORMS_NOTIFY_TO || undefined,
  };
}

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim();

export function buildNotification(
  siteName: string,
  form: string,
  input: Pick<SubmissionInput, 'name' | 'email' | 'message' | 'fields' | 'page_url'>
): { subject: string; text: string } {
  const who = input.name ? input.name : input.email;
  const subject = oneLine(`[${siteName}] ${form} from ${who}`).slice(0, 250);
  const lines = [`Name: ${input.name ?? '(not given)'}`, `Email: ${input.email}`];
  if (input.page_url) lines.push(`Page: ${input.page_url}`);
  for (const [k, v] of Object.entries(input.fields ?? {})) lines.push(`${k}: ${v}`);
  lines.push('', input.message, '', `Sent by the ${form} form via Loomwork.`);
  return { subject, text: lines.join('\n') };
}

interface Settings {
  site?: { name?: string | null };
  forms?: { notify_to?: string | null };
}

/** Spec 056: pipeline steps are audited as the system (no submission content). */
function auditFormStep(organizationId: string, submissionId: string, form: string, action: string, outcome: 'success' | 'failure') {
  recordAuditEvent({
    organizationId,
    actorType: 'system',
    actorLabel: 'forms',
    action,
    outcome,
    resourceType: 'form_submission',
    resourceId: submissionId,
    resourceName: form,
  });
}

export async function submitForm(
  organizationId: string,
  form: string,
  input: SubmissionInput,
  ctx: { userAgent?: string | undefined },
  env: FormsEnv = formsEnv(),
  fetchImpl: typeof fetch = fetch
): Promise<{ id: string }> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, settings: true } });
  const settings = (org.settings ?? {}) as Settings;

  // Spec 067: the plain contact route is a response too. Gates decide; it has no form definition to validate a
  // changed answer against, so a transform's change is not accepted here.
  await beforeSubmissionCreate(organizationId, { id: '', key: form }, { name: input.name ?? '', email: input.email, message: input.message, ...(input.fields ?? {}) }, {}, () => {
    throw new Error('Answers of a plain contact submission cannot be changed by a hook');
  }).catch((error: unknown) => {
    throw error instanceof HookRefusedError ? refusalForVisitor(error) : error;
  });

  const row = await prisma.formSubmission.create({
    data: {
      organizationId,
      form,
      name: input.name || null,
      email: input.email,
      message: input.message,
      fields: (input.fields ?? {}),
      pageUrl: input.page_url ?? null,
      userAgent: ctx.userAgent?.slice(0, 500) ?? null,
    },
  });

  const to = settings.forms?.notify_to || env.notifyTo;
  if (env.resendApiKey && env.from && to) {
    const { subject, text } = buildNotification(settings.site?.name || org.name, form, input);
    try {
      await sendEmail({ apiKey: env.resendApiKey, from: env.from, to, replyTo: input.email, subject, text }, fetchImpl);
      await prisma.formSubmission.update({ where: { id: row.id }, data: { notifiedAt: new Date() } });
      auditFormStep(organizationId, row.id, form, 'forms.notification.sent', 'success');
    } catch (e) {
      await prisma.formSubmission.update({
        where: { id: row.id },
        data: { notifyError: (e instanceof Error ? e.message : String(e)).slice(0, 500) },
      });
      auditFormStep(organizationId, row.id, form, 'forms.notification.failed', 'failure');
    }
  }
  return { id: row.id };
}

export async function listSubmissions(organizationId: string, opts: { form?: string; page: number; pageSize: number }) {
  const where = { organizationId, ...(opts.form && { form: opts.form }) };
  const [rows, count] = await Promise.all([
    prisma.formSubmission.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (opts.page - 1) * opts.pageSize, take: opts.pageSize }),
    prisma.formSubmission.count({ where }),
  ]);
  return {
    data: rows.map((r) => ({
      id: r.id,
      form: r.form,
      name: r.name,
      email: r.email,
      message: r.message,
      fields: r.fields,
      page_url: r.pageUrl,
      created: r.createdAt.toISOString(),
      notified: r.notifiedAt?.toISOString() ?? null,
      notify_error: r.notifyError,
    })),
    meta: {
      count,
      previous_page: opts.page > 1 ? opts.page - 1 : null,
      next_page: opts.page * opts.pageSize < count ? opts.page + 1 : null,
    },
  };
}
