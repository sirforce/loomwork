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
    // Spec 083: who it is from, as a reviewer is told after the gate. A name: never an address
    from_name: z.string().trim().max(100).refine((v) => !v.includes('@'), 'a name, not an email address').optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.access_type === 'email_allowlist' && !(v.allowed_emails?.length)) {
      ctx.addIssue({ code: 'custom', path: ['allowed_emails'], message: 'allowed_emails is required for email_allowlist' });
    }
    // Spec 083: a member's sign-in is what opens a team link; a password on one was stored and never asked for
    if (v.access_type === 'login_required' && v.password !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: 'a password cannot be set on a login_required link: signing in is what opens it' });
    }
  });

export const verifyEmailSchema = z.object({ email }).strict();
export const verifyCodeSchema = z.object({ email, code: z.string().regex(/^\d{6}$/) }).strict();
const verdict = z.enum(['approved', 'changes_requested', 'neutral']);
const comment = z.string().trim().max(2000).optional();
export const feedbackSchema = z
  .object({
    feedback: verdict,
    comment,
    /** An anonymous reviewer's name, as they give it: stored and shown as text, never checked */
    name: z.string().trim().max(100).optional(),
    /** The id of this reviewer's own earlier response (from the answer to it), to replace it */
    response_id: z.string().regex(/^[a-z0-9]{20,40}$/).optional(),
  })
  .strict();
/** A link's token, in a body (never in an address the API would log) */
const token = z.string().min(1).max(100);
export const openMemberSchema = z.object({ token }).strict();
export const memberFeedbackSchema = z
  .object({ token, feedback: verdict, comment })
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
  /** Where the link opens. Null for a Viewer: whoever has the address can pass the draft on (spec 083) */
  preview_url: string | null;
  /** True when `preview_url` was left out because of the reader's role */
  address_withheld: boolean;
  /** What the address shows a person: a `page`, or the API's JSON (`data`) when no page is set up */
  opens: 'page' | 'data';
  content: { type: string; id: string };
  access_type: string;
  /** Empty for a Viewer: who the reviewers are is for Editors and above. `people_count` says how many */
  allowed_emails: string[];
  people_count: number;
  /** The name the link was made with, shown to a reviewer as who it is from */
  from_name: string | null;
  responses: ResponseCounts;
  password_protected: boolean;
  expires_at: string | null;
  expired: boolean;
  version_number: number | null;
  /** The language shown; null: the item's most recently changed version, in whatever language */
  locale: string | null;
  workflow_stage_id: string | null;
  title: string | null;
  message: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
  created_by: ActorView;
}

export interface ResponseCounts {
  approved: number;
  changes_requested: number;
  neutral: number;
}

export interface PreviewViewResponse {
  viewer_email: string | null;
  /** A name an anonymous reviewer gave. Not checked */
  viewer_name: string | null;
  viewer?: ActorView | undefined;
  viewed_at: string;
  feedback: string | null;
  feedback_comment: string | null;
}

export interface PreviewLinkDetailResponse extends PreviewLinkResponse {
  /** True for a reader below Editor: views carry when and the verdict, not who or what they wrote */
  reviewers_hidden: boolean;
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
  /** `pinned`: the link shows this version whatever is saved later */
  preview: { title: string | null; message: string | null; from: string | null; expires_at: string | null; pinned: boolean };
  /** What a page needs to name the fields: keys, labels, types and choices. Null for a post (its fields are fixed) */
  model: PreviewModel | null;
}

export interface PreviewField {
  key: string;
  name?: string;
  type: string;
  [more: string]: unknown;
}
export interface PreviewModel {
  fields: PreviewField[];
  components: Record<string, { name?: string; fields: PreviewField[] }>;
}

/** What a viewer has shown so far: the link's password and, for email-gated links, a viewer pass. */
export interface ViewerProof {
  password?: string | undefined;
  pass?: string | undefined;
}

/** Why a preview was not opened, in words a preview page can act on. */
export type AccessNeed = 'password' | 'email_verification' | 'login';
