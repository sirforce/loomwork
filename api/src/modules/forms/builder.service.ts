/**
 * Forms (spec 053), admin side: CRUD, publish and versions, close, duplicate, import and export of one form, and
 * templates.
 */
import type { Form, Prisma } from '@prisma/client';
import { checkHookSteps } from './hooks.js';
import { keepHiddenSecrets } from './kept-secrets.js';
import { endingBodyProblems, validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { FORM_KEY } from './forms.schemas.js';
import { parseSettings, settingsOf, type FormSettings } from './settings.js';
import { validatePipeline, type PipelineStep } from './pipeline.js';
import { FORM_TEMPLATES, templateByKey } from './templates.js';
import { emitFormWebhook } from './form-events.js';
import { stableJson } from './definition.js';
import { endingPageWarnings } from './ending-page.js';
import { removeFormUploadsNow } from './upload-sweep.js';
import { assertEnvironmentAdmin, type Decider } from './review.service.js';

export const FORM_EXPORT_FORMAT = 'loomwork-form';

const EMPTY_DEFINITION: FormDefinition = { version: 1, layout: 'single', fields: [] };

const definitionShape = z
  .object({ fields: z.array(z.record(z.string(), z.unknown())).max(200) })
  .passthrough()
  .refine((d) => JSON.stringify(d).length <= 500_000, { message: 'The definition is too large' });

const formInput = z
  .object({
    key: z.string().regex(FORM_KEY, 'Form key must be 1-40 lowercase letters, digits or dashes'),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(2000).nullable().optional(),
    definition: definitionShape.optional(),
    settings: z.unknown().optional(),
  })
  .strict();

const formPatch = formInput.partial().strict();

function zodErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const i of error.issues) (out[i.path.join('.') || 'body'] ??= []).push(i.message);
  return out;
}

/** Settings checks on save: shape, and the pipeline (against the draft definition). */
function checkSettings(raw: unknown, def: FormDefinition, stored?: unknown): FormSettings {
  const parsed = parseSettings(raw);
  if (!parsed.success) throw ApiError.validationError(Object.fromEntries(Object.entries(parsed.errors).map(([k, v]) => [`settings.${k}`, v])));
  // Placeholders for secrets the person could not see mean "keep what is stored" (spec 066)
  const kept = keepHiddenSecrets(parsed.data, stored);
  if (kept.errors.length) throw ApiError.validationError({ pipeline: kept.errors });
  const steps = (parsed.data.pipeline?.steps ?? []) as unknown as PipelineStep[];
  const errors = validatePipeline(steps, def);
  if (errors.length) throw ApiError.validationError({ pipeline: errors });
  return parsed.data;
}

/**
 * Spec 080: an ending's rich content is refused when the form is saved, not only when it is published, so markup
 * outside the allowlist is never stored. The messages name the ending and the tag or attribute, never a value.
 */
function checkEndingBodies(def: FormDefinition) {
  const errors: string[] = [];
  for (const e of Array.isArray(def.endings) ? def.endings : []) {
    if (e?.body === undefined) continue;
    for (const p of endingBodyProblems(e.body)) errors.push(`ending ${String(e.id).slice(0, 40)}: body: ${p}`);
  }
  if (errors.length) throw ApiError.validationError({ definition: errors });
}

const defOf = (f: Pick<Form, 'definition'>) => (f.definition ?? EMPTY_DEFINITION) as unknown as FormDefinition;

export function formatForm(f: Form, opts: { full?: boolean } = { full: true }) {
  const def = defOf(f);
  const base = {
    id: f.id,
    key: f.key,
    name: f.name,
    description: f.description,
    status: f.status,
    published_version: f.publishedVersion,
    response_count: f.responseCount,
    last_response_at: f.lastResponseAt?.toISOString() ?? null,
    fields: Array.isArray(def.fields) ? def.fields.length : 0,
    created_at: f.createdAt.toISOString(),
    updated_at: f.updatedAt.toISOString(),
  };
  if (!opts.full) return base;
  const v = validateDefinition(def);
  return { ...base, definition: def, settings: settingsOf(f.settings), validation: { ok: v.ok, errors: v.errors } };
}

/**
 * A form in full, with what its owner should know but that stops nothing (spec 080, step 2): `validation.warnings`.
 * Today: an ending whose page is missing or not published.
 */
export async function formatFormFull(f: Form) {
  const formatted = formatForm(f);
  const warnings = await endingPageWarnings(f.organizationId, defOf(f));
  return { ...formatted, validation: { ...(formatted as { validation: { ok: boolean; errors: string[] } }).validation, warnings } };
}

export async function getFormOrThrow(organizationId: string, id: string): Promise<Form> {
  const form = await prisma.form.findFirst({ where: { id, organizationId } });
  if (!form) throw ApiError.notFound('Form', id);
  return form;
}

async function assertKeyFree(organizationId: string, key: string, exceptId?: string) {
  const existing = await prisma.form.findUnique({ where: { organizationId_key: { organizationId, key } } });
  if (existing && existing.id !== exceptId) throw ApiError.alreadyExists('Form', 'key', key);
}

export async function listForms(organizationId: string, opts: { status?: string | undefined; q?: string | undefined }) {
  const forms = await prisma.form.findMany({
    where: {
      organizationId,
      ...(opts.status && { status: opts.status }),
      ...(opts.q && { OR: [{ name: { contains: opts.q, mode: 'insensitive' as const } }, { key: { contains: opts.q.toLowerCase() } }] }),
    },
    orderBy: { updatedAt: 'desc' },
  });
  return { data: forms.map((f) => formatForm(f, { full: false })), meta: { count: forms.length } };
}

export async function createForm(organizationId: string, body: unknown) {
  const parsed = formInput.safeParse(body ?? {});
  if (!parsed.success) throw ApiError.validationError(zodErrors(parsed.error));
  const input = parsed.data;
  const def = (input.definition ?? EMPTY_DEFINITION) as unknown as FormDefinition;
  checkEndingBodies(def);
  const settings = checkSettings(input.settings ?? {}, def);
  await checkHookSteps(organizationId, (settings.pipeline?.steps ?? []) as unknown as PipelineStep[]);
  await assertKeyFree(organizationId, input.key);
  const form = await prisma.form.create({
    data: {
      organizationId,
      key: input.key,
      name: input.name,
      description: input.description ?? null,
      definition: def as unknown as Prisma.InputJsonValue,
      settings: settings as Prisma.InputJsonValue,
    },
  });
  return formatFormFull(form);
}

/** A pipeline's steps as plain text, to see whether a save changes them */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sorted(x)])) : v;
const stepsText = (settings: unknown) => JSON.stringify(sorted(((settings ?? {}) as { pipeline?: { steps?: unknown } }).pipeline?.steps ?? []));
const hasReviewStep = (settings: unknown) => (((settings ?? {}) as { pipeline?: { steps?: Array<{ type?: unknown }> } }).pipeline?.steps ?? []).some((x) => x?.type === 'review');

export async function updateForm(organizationId: string, id: string, body: unknown, decider?: Decider) {
  const form = await getFormOrThrow(organizationId, id);
  const parsed = formPatch.safeParse(body ?? {});
  if (!parsed.success) throw ApiError.validationError(zodErrors(parsed.error));
  const input = parsed.data;
  const def = (input.definition ?? defOf(form)) as unknown as FormDefinition;
  if (input.definition) checkEndingBodies(def);
  const settings = input.settings !== undefined ? checkSettings(input.settings, def, form.settings) : undefined;
  // Spec 068: who reviews, what they may choose and where a review leads are the step's settings, and the
  // pipeline around it decides whether a response reaches it at all. Changing a pipeline that has a review
  // step (or had one) is for the environment's Admins, or an Editor could name themselves or route round it.
  if (decider && settings && stepsText(settings) !== stepsText(form.settings) && (hasReviewStep(settings) || hasReviewStep(form.settings))) {
    assertEnvironmentAdmin(decider, 'Changing a pipeline that has a review step');
  }
  if (settings) await checkHookSteps(organizationId, (settings.pipeline?.steps ?? []) as unknown as PipelineStep[]);
  if (input.key && input.key !== form.key) await assertKeyFree(organizationId, input.key, id);
  const updated = await prisma.form.update({
    where: { id },
    data: {
      ...(input.key && { key: input.key }),
      ...(input.name && { name: input.name }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.definition && { definition: def as unknown as Prisma.InputJsonValue }),
      ...(settings && { settings: settings as Prisma.InputJsonValue }),
    },
  });
  return formatFormFull(updated);
}

export async function deleteForm(organizationId: string, id: string) {
  await getFormOrThrow(organizationId, id);
  await prisma.form.delete({ where: { id } });
  // Spec 082: its responses and drafts went with it, so nothing uses its files any more. They go now, where they
  // can; what cannot be removed now (and files from before uploads were recorded) is left to the sweep.
  await removeFormUploadsNow(organizationId, id);
}

/** Publish the draft: validate it (and the pipeline), then snapshot it unless it equals the latest version. */
export async function publishForm(organizationId: string, id: string, actor = 'system') {
  const form = await getFormOrThrow(organizationId, id);
  const def = defOf(form);
  const v = validateDefinition(def);
  const pipelineErrors = validatePipeline((settingsOf(form.settings).pipeline?.steps ?? []) as unknown as PipelineStep[], def);
  if (!v.ok || pipelineErrors.length) {
    throw ApiError.validationError({ ...(!v.ok && { definition: v.errors }), ...(pipelineErrors.length && { pipeline: pipelineErrors }) });
  }
  const latest = form.publishedVersion
    ? await prisma.formVersion.findUnique({ where: { formId_version: { formId: id, version: form.publishedVersion } } })
    : null;
  const unchanged = latest && stableJson(latest.definition) === stableJson(def);
  const version = unchanged ? form.publishedVersion! : (form.publishedVersion ?? 0) + 1;
  if (!unchanged) await prisma.formVersion.create({ data: { formId: id, version, definition: def as unknown as Prisma.InputJsonValue } });
  const updated = await prisma.form.update({ where: { id }, data: { status: 'published', publishedVersion: version } });
  await emitFormWebhook(organizationId, 'form.published', updated, null, { field: 'published_version', from: form.publishedVersion, to: version }, actor);
  return { ...(await formatFormFull(updated)), version };
}

export async function closeForm(organizationId: string, id: string, actor = 'system') {
  const form = await getFormOrThrow(organizationId, id);
  const updated = await prisma.form.update({ where: { id }, data: { status: 'closed' } });
  if (form.status !== 'closed') await emitFormWebhook(organizationId, 'form.closed', updated, null, { field: 'status', from: form.status, to: 'closed' }, actor);
  return formatFormFull(updated);
}

export async function listVersions(organizationId: string, id: string) {
  await getFormOrThrow(organizationId, id);
  const versions = await prisma.formVersion.findMany({ where: { formId: id }, orderBy: { version: 'desc' } });
  return {
    data: versions.map((v) => ({ version: v.version, published_at: v.publishedAt.toISOString(), definition: v.definition })),
    meta: { count: versions.length },
  };
}

/** A free key based on `base`: base, base-2, base-3, ... */
async function freeKey(organizationId: string, base: string): Promise<string> {
  const stem = base.slice(0, 36).replace(/-+$/, '') || 'form';
  for (let n = 1; n < 1000; n++) {
    const key = n === 1 ? stem : `${stem}-${n}`;
    if (!(await prisma.form.findUnique({ where: { organizationId_key: { organizationId, key } } }))) return key;
  }
  throw ApiError.conflict('No free form key');
}

export async function duplicateForm(organizationId: string, id: string, body: unknown) {
  const form = await getFormOrThrow(organizationId, id);
  const b = (body ?? {}) as { key?: unknown; name?: unknown };
  const key = typeof b.key === 'string' && FORM_KEY.test(b.key) ? b.key : await freeKey(organizationId, `${form.key}-copy`);
  await assertKeyFree(organizationId, key);
  const copy = await prisma.form.create({
    data: {
      organizationId,
      key,
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 200) : `${form.name} (copy)`.slice(0, 200),
      description: form.description,
      definition: form.definition as Prisma.InputJsonValue,
      settings: form.settings as Prisma.InputJsonValue,
    },
  });
  return formatFormFull(copy);
}

export async function exportForm(organizationId: string, id: string) {
  const form = await getFormOrThrow(organizationId, id);
  return {
    format: FORM_EXPORT_FORMAT,
    version: 1,
    exported_at: new Date().toISOString(),
    form: { key: form.key, name: form.name, description: form.description, definition: form.definition, settings: settingsOf(form.settings) },
  };
}

export async function importForm(organizationId: string, body: unknown) {
  const b = (body ?? {}) as { format?: unknown; version?: unknown; form?: Record<string, unknown> };
  if (b.format !== FORM_EXPORT_FORMAT || b.version !== 1 || !b.form || typeof b.form !== 'object') {
    throw ApiError.validationError({ format: ['Not a Loomwork form export (format "loomwork-form", version 1)'] });
  }
  const key = typeof b.form.key === 'string' && FORM_KEY.test(b.form.key) ? b.form.key : 'imported-form';
  const free = await freeKey(organizationId, key);
  return createForm(organizationId, {
    key: free,
    name: b.form.name,
    ...(b.form.description !== undefined && { description: b.form.description }),
    ...(b.form.definition !== undefined && { definition: b.form.definition }),
    ...(b.form.settings !== undefined && { settings: b.form.settings }),
  });
}

export function listTemplates() {
  return { data: FORM_TEMPLATES.map((t) => ({ id: t.key, key: t.key, name: t.name, description: t.description, definition: t.definition, settings: t.settings })) };
}

export async function createFromTemplate(organizationId: string, body: unknown) {
  const b = (body ?? {}) as { template?: unknown; key?: unknown; name?: unknown };
  const t = typeof b.template === 'string' ? templateByKey(b.template) : undefined;
  if (!t) throw ApiError.notFound('Template', typeof b.template === 'string' ? b.template : undefined);
  const key = typeof b.key === 'string' ? b.key : await freeKey(organizationId, t.key);
  return createForm(organizationId, {
    key,
    name: typeof b.name === 'string' && b.name.trim() ? b.name : t.name,
    description: t.description,
    definition: t.definition,
    settings: t.settings,
  });
}
