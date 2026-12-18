/**
 * Form settings (spec 053): notifications, auto-reply, processing pipeline, workflow, spam, limits and
 * confirmation. Only `publicSettings` ever reaches a site.
 */
import { z } from 'zod';

export const DEFAULT_STATUSES = ['new', 'in_review', 'in_progress', 'waiting', 'done'];
export const DEFAULT_DISPOSITIONS = ['qualified', 'not_qualified', 'resolved', 'duplicate', 'spam'];
export const DEFAULT_MIN_SECONDS = 3;

const httpUrl = z
  .string()
  .max(2000)
  .refine((u) => /^https?:\/\/[^\s]+$/i.test(u), { message: 'Must be an http(s) URL' });
const email = z.string().trim().email().max(320);
const label = z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'Use lowercase letters, digits, - or _ (40 max)');
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Must be a date and time' });

export const settingsSchema = z
  .object({
    notify: z.object({ enabled: z.boolean().optional(), to: z.array(email).max(20).optional() }).strict().optional(),
    autoreply: z
      .object({
        enabled: z.boolean().optional(),
        email_field: z.string().max(40).optional(),
        subject: z.string().max(250).optional(),
        body: z.string().max(10_000).optional(),
      })
      .strict()
      .optional(),
    pipeline: z.object({ steps: z.array(z.record(z.string(), z.unknown())).max(50) }).strict().optional(),
    workflow: z
      .object({
        statuses: z.array(label).min(1).max(20).optional(),
        dispositions: z.array(label).max(30).optional(),
        default_assignee: email.optional(),
      })
      .strict()
      .optional(),
    spam: z
      .object({
        turnstile: z.boolean().optional(),
        min_seconds: z.number().int().min(0).max(3600).optional(),
        block_emails: z.array(z.string().trim().min(1).max(320)).max(500).optional(),
        block_words: z.array(z.string().trim().min(1).max(100)).max(500).optional(),
      })
      .strict()
      .optional(),
    limits: z
      .object({
        max_responses: z.number().int().min(1).optional(),
        open_at: isoDate.optional(),
        close_at: isoDate.optional(),
        one_per_email: z.boolean().optional(),
        closed_message: z.string().max(2000).optional(),
      })
      .strict()
      .optional(),
    confirmation: z.object({ redirect_url: httpUrl.optional() }).strict().optional(),
    save_and_continue: z.boolean().optional(),
    partial_entries: z.boolean().optional(),
  })
  .strict();

export type FormSettings = z.infer<typeof settingsSchema>;

export type ParsedSettings = { success: true; data: FormSettings } | { success: false; errors: Record<string, string[]> };

export function parseSettings(input: unknown): ParsedSettings {
  const r = settingsSchema.safeParse(input ?? {});
  if (r.success) return { success: true, data: r.data };
  const errors: Record<string, string[]> = {};
  for (const issue of r.error.issues) {
    const path = issue.path.join('.') || 'settings';
    (errors[path] ??= []).push(issue.message);
  }
  return { success: false, errors };
}

/** Settings as stored (already validated), read leniently. */
export const settingsOf = (raw: unknown): FormSettings => (raw && typeof raw === 'object' ? (raw as FormSettings) : {});

export function workflowOf(settings: FormSettings): { statuses: string[]; dispositions: string[]; default_assignee: string | null } {
  return {
    statuses: settings.workflow?.statuses?.length ? settings.workflow.statuses : DEFAULT_STATUSES,
    dispositions: settings.workflow?.dispositions ?? DEFAULT_DISPOSITIONS,
    default_assignee: settings.workflow?.default_assignee ?? null,
  };
}

export interface FormState {
  status: string;
  settings: unknown;
  responseCount: number;
}

export type ClosedState = { closed: false } | { closed: true; reason: 'closed' | 'not_open' | 'ended' | 'full' };

export function closedState(form: FormState, now: Date): ClosedState {
  const s = settingsOf(form.settings);
  if (form.status === 'closed') return { closed: true, reason: 'closed' };
  if (s.limits?.open_at && now < new Date(s.limits.open_at)) return { closed: true, reason: 'not_open' };
  if (s.limits?.close_at && now >= new Date(s.limits.close_at)) return { closed: true, reason: 'ended' };
  if (s.limits?.max_responses !== undefined && form.responseCount >= s.limits.max_responses) return { closed: true, reason: 'full' };
  return { closed: false };
}

export function turnstileEnabled(settings: FormSettings, turnstileConfigured: boolean): boolean {
  return turnstileConfigured && settings.spam?.turnstile !== false;
}

/** What a site may know about a form's settings: never addresses, routing, rules or secrets. */
export function publicSettings(form: FormState, server: { turnstileConfigured: boolean }, now: Date) {
  const s = settingsOf(form.settings);
  const closed = closedState(form, now).closed;
  return {
    turnstile: turnstileEnabled(s, server.turnstileConfigured),
    closed,
    closed_message: closed ? (s.limits?.closed_message ?? null) : null,
    save_and_continue: s.save_and_continue === true,
    partial_entries: s.partial_entries === true,
  };
}
