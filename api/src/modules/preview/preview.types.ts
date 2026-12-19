/**
 * Preview links (spec 016; identities and access fixes from spec 051): a link that shows one item's unpublished
 * content to people without an account.
 */
import { z } from 'zod';

export const MAX_LINKS_PER_ITEM = 50;
export const DEFAULT_EXPIRES_DAYS = 7;
export const MAX_EXPIRES_DAYS = 90;
export const MAX_FEEDBACK_PER_LINK = 500;

const email = z.string().trim().toLowerCase().email().max(254);

export const createPreviewSchema = z
  .object({
    access_type: z.enum(['public', 'login_required', 'email_allowlist']),
    allowed_emails: z.array(email).max(50).optional(),
    // bcrypt reads the first 72 bytes
    password: z.string().min(8).max(72).refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'at most 72 bytes').optional(),
    expires_in_days: z.number().int().min(1).max(MAX_EXPIRES_DAYS).optional(),
    version_number: z.number().int().min(1).nullish(),
    locale: z.string().regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/).optional(),
    workflow_stage_id: z.string().max(50).nullish(),
    title: z.string().trim().max(200).optional(),
    message: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.access_type === 'email_allowlist' && !(v.allowed_emails?.length)) {
      ctx.addIssue({ code: 'custom', path: ['allowed_emails'], message: 'allowed_emails is required for email_allowlist' });
    }
  });

export const verifyEmailSchema = z.object({ email }).strict();
export const verifyCodeSchema = z.object({ email, code: z.string().regex(/^\d{6}$/) }).strict();
export const feedbackSchema = z
  .object({ feedback: z.enum(['approved', 'changes_requested', 'neutral']), comment: z.string().trim().max(2000).optional() })
  .strict();
export const listPreviewQuery = z.object({ include_expired: z.enum(['true', 'false']).optional() });

export type CreatePreviewLinkInput = z.infer<typeof createPreviewSchema>;
export type SubmitFeedbackInput = z.infer<typeof feedbackSchema>;

export interface ActorView {
  type: string;
  id: string;
  email?: string;
  label?: string;
}

export interface PreviewLinkResponse {
  id: string;
  preview_url: string;
  content: { type: string; id: string };
  access_type: string;
  allowed_emails: string[];
  password_protected: boolean;
  expires_at: string | null;
  expired: boolean;
  version_number: number | null;
  workflow_stage_id: string | null;
  title: string | null;
  message: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
  created_by: ActorView;
}

export interface PreviewViewResponse {
  viewer_email: string | null;
  viewer?: ActorView | undefined;
  viewed_at: string;
  feedback: string | null;
  feedback_comment: string | null;
}

export interface PreviewLinkDetailResponse extends PreviewLinkResponse {
  views: PreviewViewResponse[];
}

export interface PreviewContentResponse {
  content_type: string;
  content_id: string;
  version_number: number;
  locale: string;
  title: string;
  slug: string | null;
  status: string;
  fields: Record<string, unknown>;
  last_modified: string;
  preview: { title: string | null; message: string | null; expires_at: string | null };
}

/** What a viewer has shown so far: the link's password and, for email-gated links, a viewer pass. */
export interface ViewerProof {
  password?: string | undefined;
  pass?: string | undefined;
}

/** Why a preview was not opened, in words a preview page can act on. */
export type AccessNeed = 'password' | 'email_verification' | 'login';
