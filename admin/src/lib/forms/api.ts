/**
 * Browser client for the forms admin API (spec 053).
 *
 * Every call goes to the same-origin proxy at /api/forms/..., which checks the
 * user's role, adds the active environment's write key and the actor header, and
 * forwards to /v2/admin/forms/... on the CMS API. Keys never reach the browser.
 *
 * Responses are normalized: the API speaks snake_case; the UI uses camelCase.
 */
import type { FormDefinition } from '@loomwork-cms/forms';
import type {
  FieldReport,
  Form,
  FormReport,
  FormSettings,
  FormSummary,
  FormTemplate,
  FormVersion,
  Paged,
  Submission,
  SubmissionEvent,
  SubmissionFilters,
  SubmissionPatch,
} from './types';
import { proxyFetch } from '@/lib/proxy-fetch';
import type { LinkCheck, ReviewInfo } from './review';

export const FORMS_PROXY = '/api/forms';

export class FormsApiError extends Error {
  constructor(
    public status: number,
    public code: string | undefined,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'FormsApiError';
  }

  /** Definition or settings problems returned by publish/save (422). */
  get problems(): string[] {
    const d = this.details as { errors?: unknown } | undefined;
    const errors = d?.errors;
    if (Array.isArray(errors)) return errors.map(String);
    if (errors && typeof errors === 'object') {
      return Object.entries(errors as Record<string, unknown>).flatMap(([k, v]) =>
        (Array.isArray(v) ? v : [v]).map((m) => `${k}: ${String(m)}`)
      );
    }
    return [];
  }
}

type Json = Record<string, unknown>;
const pick = <T>(o: Json, ...keys: string[]): T | undefined => {
  for (const k of keys) if (o[k] !== undefined) return o[k] as T;
  return undefined;
};
const str = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || fallback);

export function toFormSummary(o: Json): FormSummary {
  return {
    id: String(o.id),
    key: String(o.key ?? ''),
    name: String(o.name ?? o.key ?? ''),
    description: str(o.description),
    status: (o.status as FormSummary['status']) ?? 'draft',
    responseCount: num(pick(o, 'response_count', 'responseCount', 'responses')),
    lastResponseAt: str(pick(o, 'last_response_at', 'lastResponseAt')),
    publishedVersion: (pick<number | null>(o, 'published_version', 'publishedVersion') ?? null) as number | null,
    updatedAt: str(pick(o, 'updated_at', 'updatedAt', 'updated')),
    createdAt: str(pick(o, 'created_at', 'createdAt', 'created')),
  };
}

export function toForm(o: Json): Form {
  const definition = (o.definition as FormDefinition) ?? { version: 1, layout: 'steps', fields: [] };
  return {
    ...toFormSummary(o),
    definition: { ...definition, fields: definition.fields ?? [] },
    settings: (o.settings as FormSettings) ?? {},
  };
}

export function toSubmission(o: Json): Submission {
  return {
    id: String(o.id),
    formId: str(pick(o, 'form_id', 'formId')),
    version: (pick<number>(o, 'version') ?? null) as number | null,
    answers: (o.answers as Record<string, unknown>) ?? (o.fields as Record<string, unknown>) ?? {},
    score: (pick<number>(o, 'score') ?? null) as number | null,
    hidden: (o.hidden as Record<string, string>) ?? {},
    meta: (o.meta as Record<string, unknown>) ?? {},
    status: String(o.status ?? 'new'),
    disposition: str(o.disposition),
    assignee: str(o.assignee),
    tags: Array.isArray(o.tags) ? (o.tags as string[]) : [],
    dueAt: str(pick(o, 'due_at', 'dueAt')),
    spam: Boolean(o.spam),
    starred: Boolean(o.starred),
    read: Boolean(o.read),
    ending: str(o.ending),
    pipeline: (o.pipeline as Submission['pipeline']) ?? null,
    createdAt: String(pick(o, 'created_at', 'createdAt', 'created') ?? ''),
    updatedAt: str(pick(o, 'updated_at', 'updatedAt')),
  };
}

export function toEvent(o: Json): SubmissionEvent {
  return {
    id: String(o.id ?? `${o.type}-${o.created_at ?? o.createdAt}`),
    type: String(o.type),
    actor: str(o.actor),
    data: (o.data as Record<string, unknown>) ?? {},
    createdAt: String(pick(o, 'created_at', 'createdAt') ?? ''),
  };
}

function toFieldReport(o: Json): FieldReport {
  const numeric = o.numeric as Json | undefined;
  const choices = (o.choices ?? o.counts) as unknown;
  return {
    key: String(o.key),
    label: String(o.label ?? o.key),
    type: String(o.type ?? ''),
    answered: num(pick(o, 'answered', 'responses', 'count')),
    ...(Array.isArray(choices) && {
      choices: (choices as Json[]).map((c) => ({ value: String(c.value), label: String(c.label ?? c.value), count: num(c.count) })),
    }),
    ...(numeric && {
      numeric: {
        average: (pick<number>(numeric, 'average', 'avg', 'mean') ?? null) as number | null,
        median: (pick<number>(numeric, 'median') ?? null) as number | null,
        min: (pick<number>(numeric, 'min') ?? null) as number | null,
        max: (pick<number>(numeric, 'max') ?? null) as number | null,
        distribution: Array.isArray(numeric.distribution)
          ? (numeric.distribution as Json[]).map((d) => ({ value: num(d.value), count: num(d.count) }))
          : [],
      },
    }),
    ...(o.nps !== undefined && o.nps !== null && {
      nps: {
        score: num((o.nps as Json).score),
        promoters: num((o.nps as Json).promoters),
        passives: num((o.nps as Json).passives),
        detractors: num((o.nps as Json).detractors),
      },
    }),
    ...(Array.isArray(o.recent) && {
      recent: (o.recent as unknown[]).map((r) =>
        r && typeof r === 'object' ? { value: String((r as Json).value ?? ''), at: str(pick(r as Json, 'at', 'created_at')) ?? undefined } : { value: String(r) }
      ),
    }),
  };
}

export function toReport(o: Json): FormReport {
  const totals = (o.totals as Json) ?? {};
  const submissions = num(pick(totals, 'submissions', 'total') ?? pick(o, 'submissions'));
  const views = num(pick(o, 'views') ?? pick(totals, 'views'));
  const starts = num(pick(o, 'starts') ?? pick(totals, 'starts'));
  const rate = pick<number>(o, 'completion_rate', 'completionRate');
  const fields = (pick<unknown>(o, 'fields', 'field_summaries') as Json[] | Record<string, Json> | undefined) ?? [];
  const fieldList = Array.isArray(fields) ? fields : Object.entries(fields).map(([key, v]) => ({ key, ...v }));
  return {
    submissions,
    spam: num(pick(totals, 'spam') ?? pick(o, 'spam')),
    views,
    starts,
    completionRate: rate ?? (starts > 0 ? submissions / starts : null),
    byStatus: (pick<Record<string, number>>(o, 'by_status', 'byStatus') ?? pick(totals, 'by_status') ?? {}) as Record<string, number>,
    byDisposition: (pick<Record<string, number>>(o, 'by_disposition', 'byDisposition') ?? pick(totals, 'by_disposition') ?? {}) as Record<
      string,
      number
    >,
    daily: ((pick<Json[]>(o, 'daily', 'days') ?? []) as Json[]).map((d) => ({
      day: String(d.day ?? d.date),
      submissions: num(d.submissions),
      views: num(d.views),
      starts: num(d.starts),
    })),
    fields: fieldList.map(toFieldReport),
  };
}

// ---------------------------------------------------------------------------

/** The proxy URL for an API path. The Admin UI redirects trailing slashes away; the proxy adds them back. */
export const proxyUrl = (path: string) => `${FORMS_PROXY}${path.replace(/\/+(\?|$)/, '$1')}`;

async function request<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await proxyFetch(proxyUrl(path), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Json;
    const message = String(body.message ?? body.error ?? body.detail ?? `Request failed (${res.status})`);
    throw new FormsApiError(res.status, body.code as string | undefined, message, body.details);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
const query = (params: object) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};
const data = <T>(r: unknown): T => (r as { data: T }).data;

export interface FormInput {
  key: string;
  name: string;
  description?: string | null;
  definition?: FormDefinition;
  settings?: FormSettings;
}

export const formsApi = {
  async list(params: { q?: string; status?: string } = {}): Promise<FormSummary[]> {
    const r = await request(`/${query(params)}`);
    return data<Json[]>(r).map(toFormSummary);
  },
  async get(id: string): Promise<Form> {
    return toForm(data<Json>(await request(`/${id}/`)));
  },
  async create(input: FormInput): Promise<Form> {
    return toForm(data<Json>(await request('/', { method: 'POST', ...json(input) })));
  },
  async update(id: string, patch: Partial<FormInput>): Promise<Form> {
    const r = await request(`/${id}/`, { method: 'PATCH', ...json(patch) });
    return r ? toForm(data<Json>(r)) : this.get(id);
  },
  remove(id: string): Promise<void> {
    return request(`/${id}/`, { method: 'DELETE' });
  },
  async publish(id: string): Promise<{ version: number | null }> {
    const r = (await request(`/${id}/publish/`, { method: 'POST', ...json({}) })) as { data?: Json } | undefined;
    const d = r?.data ?? {};
    return { version: (pick<number>(d, 'version', 'published_version') ?? null) as number | null };
  },
  close(id: string): Promise<unknown> {
    return request(`/${id}/close/`, { method: 'POST', ...json({}) });
  },
  async versions(id: string): Promise<FormVersion[]> {
    return data<Json[]>(await request(`/${id}/versions/`)).map((v) => ({
      version: num(v.version),
      definition: v.definition as FormDefinition,
      publishedAt: str(pick(v, 'published_at', 'publishedAt')),
    }));
  },
  async duplicate(id: string): Promise<Form> {
    return toForm(data<Json>(await request(`/${id}/duplicate/`, { method: 'POST', ...json({}) })));
  },
  async templates(): Promise<FormTemplate[]> {
    return data<Json[]>(await request('/templates/')).map((t) => ({
      id: String(t.id ?? t.key),
      name: String(t.name),
      description: String(t.description ?? ''),
      definition: (t.definition as FormDefinition) ?? { fields: [] },
      ...(t.category !== undefined && { category: String(t.category) }),
    }));
  },
  async fromTemplate(template: string, input: { key: string; name: string }): Promise<Form> {
    return toForm(data<Json>(await request('/from-template/', { method: 'POST', ...json({ template, ...input }) })));
  },

  // Submissions
  async submissions(formId: string, filters: SubmissionFilters = {}): Promise<Paged<Submission>> {
    const r = (await request(`/${formId}/submissions/${query(filters)}`)) as { data: Json[]; meta?: Json };
    const meta = r.meta ?? {};
    return {
      data: r.data.map(toSubmission),
      count: num(meta.count, r.data.length),
      nextPage: (meta.next_page as number | null) ?? null,
      previousPage: (meta.previous_page as number | null) ?? null,
    };
  },
  async submission(sid: string): Promise<Submission> {
    return toSubmission(data<Json>(await request(`/submissions/${sid}/`)));
  },
  async updateSubmission(sid: string, patch: SubmissionPatch): Promise<Submission | null> {
    const r = (await request(`/submissions/${sid}/`, { method: 'PATCH', ...json(patch) })) as { data?: Json } | undefined;
    return r?.data ? toSubmission(r.data) : null;
  },
  bulkUpdate(formId: string, ids: string[], set: SubmissionPatch): Promise<unknown> {
    return request(`/${formId}/submissions/`, { method: 'PATCH', ...json({ ids, set }) });
  },
  addNote(sid: string, body: string): Promise<unknown> {
    return request(`/submissions/${sid}/notes/`, { method: 'POST', ...json({ body }) });
  },
  async events(sid: string): Promise<SubmissionEvent[]> {
    return data<Json[]>(await request(`/submissions/${sid}/events/`)).map(toEvent);
  },
  /** Decide a review (spec 068). `token`: the token of the email link the person opened, when they came from one. */
  review(sid: string, decision: string, comment: string, token?: string): Promise<unknown> {
    return request(`/submissions/${sid}/review/`, { method: 'POST', ...json({ decision, ...(comment.trim() && { comment: comment.trim() }), ...(token && { token }) }) });
  },
  /** What a response offers a reviewer now (null when it is not waiting) */
  async reviewInfo(sid: string): Promise<ReviewInfo | null> {
    return (data<Json>(await request(`/submissions/${sid}/`)).review as ReviewInfo | null | undefined) ?? null;
  },
  /** Check an email action link without deciding anything */
  async checkReviewLink(sid: string, decision: string, token: string): Promise<LinkCheck> {
    return data<LinkCheck>(await request(`/submissions/${sid}/review/link/`, { method: 'POST', ...json({ decision, token }) }));
  },
  rerun(sid: string, fromStep?: string): Promise<unknown> {
    return request(`/submissions/${sid}/rerun/`, { method: 'POST', ...json(fromStep ? { from_step: fromStep } : {}) });
  },

  // Reports and exports
  async report(formId: string, range: { from?: string; to?: string } = {}): Promise<FormReport> {
    return toReport(data<Json>(await request(`/${formId}/report/${query(range)}`)));
  },
  /** Where a response's file is downloaded from: the API, through the proxy (spec 082). Never the storage address. */
  fileUrl(formId: string, submissionId: string, field: string): string {
    return `${FORMS_PROXY}/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(submissionId)}/files/${encodeURIComponent(field)}/`;
  },
  /** What happens to uploaded files in this environment (spec 082): read-only. */
  async uploadPolicy(): Promise<UploadPolicyInfo> {
    const d = data<Json>(await request('/uploads/policy/'));
    const days = (v: unknown) => (typeof v === 'number' ? v : null);
    return { graceHours: typeof d.grace_hours === 'number' ? d.grace_hours : 24, formUploadsDays: days(d.form_uploads_days), formSubmissionsDays: days(d.form_submissions_days), sweepSchedule: String(d.sweep_schedule ?? '') };
  },
  exportUrl(formId: string, format: 'csv' | 'json', filters: SubmissionFilters = {}): string {
    const { page: _p, page_size: _s, ...rest } = filters;
    void _p;
    void _s;
    return `${FORMS_PROXY}/${formId}/export.${format}${query(rest)}`;
  },
};

export interface UploadPolicyInfo {
  graceHours: number;
  formUploadsDays: number | null;
  formSubmissionsDays: number | null;
  sweepSchedule: string;
}

/** The JSON file a form exports to and imports from (definition and settings). */
export interface FormExportFile {
  loomwork: 'form';
  version: 1;
  form: { key: string; name: string; description: string | null; definition: FormDefinition; settings: FormSettings };
}

export function toExportFile(form: Form): FormExportFile {
  return {
    loomwork: 'form',
    version: 1,
    form: { key: form.key, name: form.name, description: form.description, definition: form.definition, settings: form.settings },
  };
}

/** Parse an imported file; accepts our export format or a bare definition. */
export function parseImportFile(text: string): FormInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  const o = parsed as Json;
  const form = (o?.loomwork === 'form' ? o.form : o) as Json | undefined;
  if (!form || typeof form !== 'object') throw new Error('The file does not contain a form.');
  const definition = (form.definition ?? (Array.isArray(form.fields) ? form : undefined)) as FormDefinition | undefined;
  if (!definition || !Array.isArray(definition.fields)) throw new Error('The file has no form definition (fields).');
  const key = typeof form.key === 'string' ? form.key : 'imported-form';
  return {
    key,
    name: typeof form.name === 'string' ? form.name : 'Imported form',
    description: typeof form.description === 'string' ? form.description : null,
    definition,
    ...(form.settings && typeof form.settings === 'object' ? { settings: form.settings as FormSettings } : {}),
  };
}

export function downloadFile(filename: string, contents: string, type = 'application/json') {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
