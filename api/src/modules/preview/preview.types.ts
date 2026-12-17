
// =============================================================================
// API Input Types
// =============================================================================

export interface CreatePreviewLinkInput {
  access_type: 'public' | 'login_required' | 'email_allowlist';
  allowed_emails?: string[];
  password?: string;
  expires_in_days?: number;
  version_number?: number | null;
  workflow_stage_id?: string | null;
  title?: string;
  message?: string;
}

export interface SubmitFeedbackInput {
  feedback: 'approved' | 'changes_requested' | 'neutral';
  comment?: string;
}

export interface VerifyEmailInput {
  email: string;
}

export interface VerifyCodeInput {
  email: string;
  code: string;
}

// =============================================================================
// API Response Types
// =============================================================================

export interface PreviewLinkResponse {
  id: string;
  preview_url: string;
  access_type: string;
  allowed_emails: string[];
  expires_at: string | null;
  version_number: number | null;
  workflow_stage_id: string | null;
  title: string | null;
  message: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
  created_by: {
    id: string;
    name: string;
    email: string;
  };
}

export interface PreviewLinkDetailResponse extends PreviewLinkResponse {
  views: PreviewViewResponse[];
}

export interface PreviewViewResponse {
  viewer_email: string | null;
  viewer_user?: {
    id: string;
    name: string;
  } | undefined;
  viewed_at: string;
  feedback: string | null;
  feedback_comment: string | null;
}

export interface PreviewContentResponse {
  id: string;
  content_type: string;
  content_id: string;
  version_number: number | null;
  title: string;
  slug: string;
  status: string;
  fields: Record<string, unknown>;
  metadata: PreviewMetadata;
  preview: {
    title: string | null;
    message: string | null;
    created_by: {
      id: string;
      name: string;
    };
    expires_at: string | null;
  };
  workflow?: {
    id: string;
    name: string;
    stage: string;
    status: string;
  };
  schedule?: {
    type: string;
    publish_at: string | null;
    unpublish_at: string | null;
  };
}

export interface PreviewMetadata {
  content_type: string;
  page_type?: string | undefined;
  collection?: string | undefined;
  slug: string;
  status: string;
  locale: string;
  last_modified: string;
  modified_by?: string;
  version_number: number;
}

export interface VerificationCodeResponse {
  message: string;
  email: string;
}

export interface VerifyCodeResultResponse {
  valid: boolean;
  session_token?: string;
}

export interface FeedbackSubmittedResponse {
  status: string;
  feedback: string;
}

// =============================================================================
// List Options
// =============================================================================

export interface ListPreviewLinksOptions {
  includeExpired?: boolean;
}

// =============================================================================
// Internal Types
// =============================================================================

export interface PreviewAccessResult {
  allowed: boolean;
  reason?: string;
  requiresVerification?: boolean;
  viewerEmail?: string;
  viewerUserId?: string;
}
