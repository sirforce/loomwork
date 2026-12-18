/** Form submission input (spec 052). */
import { z } from 'zod';
import { isHttpUrl } from './sanitize.js';

export const FORM_KEY = /^[a-z0-9-]{1,40}$/;

const submissionSchema = z.object({
  name: z.string().trim().max(200).optional(),
  email: z.string().trim().email().max(320),
  message: z.string().trim().min(1).max(5000),
  fields: z
    .record(z.string().max(100), z.string().max(1000))
    .refine((f) => Object.keys(f).length <= 20, { message: 'At most 20 extra fields' })
    .optional(),
  page_url: z
    .string()
    .trim()
    .max(2000)
    .refine((u) => isHttpUrl(u), { message: 'Must be an http(s) URL' })
    .optional(),
  turnstile_token: z.string().max(4096).optional(),
  website: z.string().max(2000).optional(),
});

export type SubmissionInput = z.infer<typeof submissionSchema>;

export type ParsedSubmission =
  | { success: true; data: SubmissionInput; honeypot: boolean }
  | { success: false; errors: Record<string, string[]> };

export function parseSubmission(body: unknown): ParsedSubmission {
  const r = submissionSchema.safeParse(body ?? {});
  if (!r.success) return { success: false, errors: r.error.flatten().fieldErrors as Record<string, string[]> };
  return { success: true, data: r.data, honeypot: Boolean(r.data.website && r.data.website.trim()) };
}
