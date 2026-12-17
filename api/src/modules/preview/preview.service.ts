import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/index.js';
import crypto from 'crypto';
import type { ContentType, Prisma, PreviewAccessType, PreviewFeedback } from '@prisma/client';
import type {
  CreatePreviewLinkInput,
  SubmitFeedbackInput,
  PreviewLinkResponse,
  PreviewLinkDetailResponse,
  PreviewContentResponse,
  PreviewViewResponse,
  ListPreviewLinksOptions,
  PreviewAccessResult,
} from './preview.types.js';

// =============================================================================
// Constants
// =============================================================================

const PREVIEW_BASE_URL = process.env.PREVIEW_BASE_URL || 'http://localhost:3800/preview';
const DEFAULT_EXPIRES_DAYS = 7;
const MAX_EXPIRES_DAYS = 30;
const VERIFICATION_CODE_LENGTH = 6;
const VERIFICATION_CODE_EXPIRES_MINUTES = 15;

// =============================================================================
// Helper Functions
// =============================================================================

function accessTypeToDb(type: string): PreviewAccessType {
  const map: Record<string, PreviewAccessType> = {
    public: 'PUBLIC',
    login_required: 'LOGIN_REQUIRED',
    email_allowlist: 'EMAIL_ALLOWLIST',
  };
  return map[type] || 'PUBLIC';
}

function accessTypeFromDb(type: PreviewAccessType): string {
  return type.toLowerCase();
}

function feedbackToDb(feedback: string): PreviewFeedback {
  const map: Record<string, PreviewFeedback> = {
    approved: 'APPROVED',
    changes_requested: 'CHANGES_REQUESTED',
    neutral: 'NEUTRAL',
  };
  return map[feedback] || 'NEUTRAL';
}

function feedbackFromDb(feedback: PreviewFeedback | null): string | null {
  if (!feedback) return null;
  return feedback.toLowerCase();
}

function generateToken(): string {
  return crypto.randomBytes(6).toString('base64url').slice(0, 8);
}

function generateVerificationCode(): string {
  return Math.random().toString().slice(2, 2 + VERIFICATION_CODE_LENGTH);
}

// =============================================================================
// Preview Service
// =============================================================================

export class PreviewService {
  /**
   * Create a new preview link
   */
  async createPreviewLink(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    userId: string,
    input: CreatePreviewLinkInput
  ): Promise<PreviewLinkResponse> {
    // Validate content exists
    await this.validateContentExists(contentType, contentId);

    // Calculate expiration
    const expiresDays = Math.min(
      input.expires_in_days || DEFAULT_EXPIRES_DAYS,
      MAX_EXPIRES_DAYS
    );
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiresDays);

    // Validate allowed emails for email_allowlist
    if (input.access_type === 'email_allowlist') {
      if (!input.allowed_emails || input.allowed_emails.length === 0) {
        throw ApiError.badRequest('allowed_emails required for email_allowlist access type');
      }
    }

    const token = generateToken();

    const previewLink = await prisma.previewLink.create({
      data: {
        organizationId,
        contentType,
        contentId,
        versionNumber: input.version_number || null,
        accessType: accessTypeToDb(input.access_type),
        allowedEmails: input.allowed_emails || [],
        password: input.password || null, // Should be hashed in production
        token,
        expiresAt,
        workflowStageId: input.workflow_stage_id || null,
        title: input.title || null,
        message: input.message || null,
        createdById: userId,
      },
      include: {
        createdBy: true,
      },
    });

    return this.formatPreviewLinkResponse(previewLink);
  }

  /**
   * Get a preview link by ID
   */
  async getPreviewLink(
    organizationId: string,
    previewId: string
  ): Promise<PreviewLinkDetailResponse | null> {
    const previewLink = await prisma.previewLink.findFirst({
      where: {
        id: previewId,
        organizationId,
      },
      include: {
        createdBy: true,
        views: {
          include: {
            viewerUser: true,
          },
          orderBy: { viewedAt: 'desc' },
          take: 50,
        },
      },
    });

    if (!previewLink) {
      return null;
    }

    return this.formatPreviewLinkDetailResponse(previewLink);
  }

  /**
   * Get a preview link by token (public access)
   */
  async getPreviewLinkByToken(token: string): Promise<{
    previewLink: PreviewLinkResponse;
    accessType: PreviewAccessType;
    allowedEmails: string[];
    expiresAt: Date | null;
    organizationId: string;
    contentType: ContentType;
    contentId: string;
    versionNumber: number | null;
    title: string | null;
    message: string | null;
    createdBy: { id: string; name: string };
  } | null> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
      include: {
        createdBy: true,
      },
    });

    if (!previewLink) {
      return null;
    }

    // Check if expired
    if (previewLink.expiresAt && previewLink.expiresAt < new Date()) {
      return null;
    }

    return {
      previewLink: this.formatPreviewLinkResponse(previewLink),
      accessType: previewLink.accessType,
      allowedEmails: previewLink.allowedEmails,
      expiresAt: previewLink.expiresAt,
      organizationId: previewLink.organizationId,
      contentType: previewLink.contentType,
      contentId: previewLink.contentId,
      versionNumber: previewLink.versionNumber,
      title: previewLink.title,
      message: previewLink.message,
      createdBy: {
        id: previewLink.createdBy.id,
        name: previewLink.createdBy.name,
      },
    };
  }

  /**
   * List preview links for content
   */
  async listPreviewLinks(
    organizationId: string,
    contentType: ContentType,
    contentId: string,
    options: ListPreviewLinksOptions = {}
  ): Promise<PreviewLinkResponse[]> {
    const where: Record<string, unknown> = {
      organizationId,
      contentType,
      contentId,
    };

    if (!options.includeExpired) {
      where.OR = [{ expiresAt: null }, { expiresAt: { gt: new Date() } }];
    }

    const previewLinks = await prisma.previewLink.findMany({
      where,
      include: {
        createdBy: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return previewLinks.map((link) => this.formatPreviewLinkResponse(link));
  }

  /**
   * Delete/revoke a preview link
   */
  async deletePreviewLink(organizationId: string, previewId: string): Promise<void> {
    const existing = await prisma.previewLink.findFirst({
      where: {
        id: previewId,
        organizationId,
      },
    });

    if (!existing) {
      throw ApiError.notFound('Preview link not found');
    }

    await prisma.previewLink.delete({
      where: { id: previewId },
    });
  }

  /**
   * Check access for a preview link
   */
  async checkAccess(
    token: string,
    viewerEmail?: string,
    viewerUserId?: string
  ): Promise<PreviewAccessResult> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
    });

    if (!previewLink) {
      return { allowed: false, reason: 'Preview link not found' };
    }

    // Check expiration
    if (previewLink.expiresAt && previewLink.expiresAt < new Date()) {
      return { allowed: false, reason: 'Preview link has expired' };
    }

    switch (previewLink.accessType) {
      case 'PUBLIC':
        return { allowed: true };

      case 'LOGIN_REQUIRED':
        if (!viewerUserId) {
          return { allowed: false, reason: 'Login required' };
        }
        // Verify user belongs to organization
        const user = await prisma.user.findFirst({
          where: {
            id: viewerUserId,
            organizationId: previewLink.organizationId,
            isActive: true,
          },
        });
        if (!user) {
          return { allowed: false, reason: 'Access denied' };
        }
        return { allowed: true, viewerUserId };

      case 'EMAIL_ALLOWLIST':
        if (!viewerEmail) {
          return {
            allowed: false,
            reason: 'Email verification required',
            requiresVerification: true,
          };
        }
        if (!previewLink.allowedEmails.includes(viewerEmail.toLowerCase())) {
          return { allowed: false, reason: 'Email not in allowlist' };
        }
        // Check if verification code has been verified
        const verifiedCode = await prisma.previewVerificationCode.findFirst({
          where: {
            previewLinkId: previewLink.id,
            email: viewerEmail.toLowerCase(),
            usedAt: { not: null },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!verifiedCode) {
          return {
            allowed: false,
            reason: 'Email not verified',
            requiresVerification: true,
          };
        }
        return { allowed: true, viewerEmail };

      default:
        return { allowed: false, reason: 'Unknown access type' };
    }
  }

  /**
   * Send verification code for email allowlist access
   */
  async sendVerificationCode(token: string, email: string): Promise<void> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
    });

    if (!previewLink) {
      throw ApiError.notFound('Preview link not found');
    }

    if (previewLink.accessType !== 'EMAIL_ALLOWLIST') {
      throw ApiError.badRequest('Email verification not required for this preview');
    }

    const normalizedEmail = email.toLowerCase();
    if (!previewLink.allowedEmails.includes(normalizedEmail)) {
      throw ApiError.forbidden('Email not in allowlist');
    }

    const code = generateVerificationCode();
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + VERIFICATION_CODE_EXPIRES_MINUTES);

    // Delete any existing codes for this email/preview
    await prisma.previewVerificationCode.deleteMany({
      where: {
        previewLinkId: previewLink.id,
        email: normalizedEmail,
        usedAt: null,
      },
    });

    await prisma.previewVerificationCode.create({
      data: {
        previewLinkId: previewLink.id,
        email: normalizedEmail,
        code,
        expiresAt,
      },
    });

    // TODO: Send email with code
    // For now, just log it (in production, integrate with email service)
    console.log(`Verification code for ${email}: ${code}`);
  }

  /**
   * Verify email code
   */
  async verifyCode(token: string, email: string, code: string): Promise<boolean> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
    });

    if (!previewLink) {
      throw ApiError.notFound('Preview link not found');
    }

    const normalizedEmail = email.toLowerCase();
    const verificationCode = await prisma.previewVerificationCode.findFirst({
      where: {
        previewLinkId: previewLink.id,
        email: normalizedEmail,
        code,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!verificationCode) {
      return false;
    }

    // Mark code as used
    await prisma.previewVerificationCode.update({
      where: { id: verificationCode.id },
      data: { usedAt: new Date() },
    });

    return true;
  }

  /**
   * Record a view
   */
  async recordView(
    token: string,
    viewerEmail?: string,
    viewerUserId?: string,
    viewerIp?: string
  ): Promise<void> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
    });

    if (!previewLink) {
      return;
    }

    await prisma.$transaction([
      prisma.previewView.create({
        data: {
          previewLinkId: previewLink.id,
          ...(viewerEmail !== undefined && { viewerEmail: viewerEmail.toLowerCase() }),
          ...(viewerUserId !== undefined && { viewerUserId }),
          ...(viewerIp !== undefined && { viewerIp }),
        },
      }),
      prisma.previewLink.update({
        where: { id: previewLink.id },
        data: {
          viewCount: { increment: 1 },
          lastViewedAt: new Date(),
        },
      }),
    ]);
  }

  /**
   * Submit feedback
   */
  async submitFeedback(
    token: string,
    viewerEmail: string | undefined,
    viewerUserId: string | undefined,
    input: SubmitFeedbackInput
  ): Promise<void> {
    const previewLink = await prisma.previewLink.findUnique({
      where: { token },
    });

    if (!previewLink) {
      throw ApiError.notFound('Preview link not found');
    }

    // Find the most recent view from this viewer
    const normalizedEmail = viewerEmail?.toLowerCase();
    const viewerConditions: Prisma.PreviewViewWhereInput[] = [];
    if (normalizedEmail) viewerConditions.push({ viewerEmail: normalizedEmail });
    if (viewerUserId) viewerConditions.push({ viewerUserId });

    const view = await prisma.previewView.findFirst({
      where: {
        previewLinkId: previewLink.id,
        OR: viewerConditions,
      },
      orderBy: { viewedAt: 'desc' },
    });

    if (view) {
      await prisma.previewView.update({
        where: { id: view.id },
        data: {
          feedback: feedbackToDb(input.feedback),
          ...(input.comment !== undefined && { feedbackComment: input.comment }),
        },
      });
    } else {
      // Create a new view with feedback
      await prisma.previewView.create({
        data: {
          previewLinkId: previewLink.id,
          ...(viewerEmail !== undefined && { viewerEmail: viewerEmail.toLowerCase() }),
          ...(viewerUserId !== undefined && { viewerUserId }),
          feedback: feedbackToDb(input.feedback),
          ...(input.comment !== undefined && { feedbackComment: input.comment }),
        },
      });
    }
  }

  /**
   * Get content for preview
   */
  async getPreviewContent(
    token: string
  ): Promise<PreviewContentResponse | null> {
    const previewData = await this.getPreviewLinkByToken(token);
    if (!previewData) {
      return null;
    }

    const { contentType, contentId, versionNumber, title, message, createdBy, expiresAt } =
      previewData;

    let content: PreviewContentResponse | null = null;

    switch (contentType) {
      case 'PAGE':
        content = await this.getPageContent(contentId, versionNumber);
        break;
      case 'POST':
        content = await this.getPostContent(contentId, versionNumber);
        break;
      case 'COLLECTION_ITEM':
        content = await this.getCollectionItemContent(contentId, versionNumber);
        break;
    }

    if (!content) {
      return null;
    }

    content.preview = {
      title,
      message,
      created_by: createdBy,
      expires_at: expiresAt?.toISOString() || null,
    };

    return content;
  }

  // =============================================================================
  // Private Helper Methods
  // =============================================================================

  private async validateContentExists(
    contentType: ContentType,
    contentId: string
  ): Promise<void> {
    let exists = false;

    switch (contentType) {
      case 'PAGE':
        exists = !!(await prisma.page.findUnique({ where: { id: contentId } }));
        break;
      case 'POST':
        exists = !!(await prisma.post.findUnique({ where: { id: contentId } }));
        break;
      case 'COLLECTION_ITEM':
        exists = !!(await prisma.collectionItem.findUnique({ where: { id: contentId } }));
        break;
    }

    if (!exists) {
      throw ApiError.notFound('Content not found');
    }
  }

  private async getPageContent(
    pageId: string,
    versionNumber?: number | null
  ): Promise<PreviewContentResponse | null> {
    const page = await prisma.page.findUnique({
      where: { id: pageId },
      include: {
        pageType: true,
        versions: {
          where: versionNumber ? { versionNumber } : { isDraft: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    const version = page?.versions[0];
    if (!page || !version) {
      return null;
    }

    return {
      id: pageId,
      content_type: 'page',
      content_id: pageId,
      version_number: version.versionNumber,
      title: version.title,
      slug: page.slug,
      status: page.status.toLowerCase(),
      fields: version.fields as Record<string, unknown>,
      metadata: {
        content_type: 'page',
        page_type: page.pageType?.name,
        slug: page.slug,
        status: page.status.toLowerCase(),
        locale: version.locale,
        last_modified: version.createdAt.toISOString(),
        version_number: version.versionNumber,
      },
      preview: {
        title: null,
        message: null,
        created_by: { id: '', name: '' },
        expires_at: null,
      },
    };
  }

  private async getPostContent(
    postId: string,
    versionNumber?: number | null
  ): Promise<PreviewContentResponse | null> {
    const post = await prisma.post.findUnique({
      where: { id: postId },
      include: {
        author: true,
        versions: {
          where: versionNumber ? { versionNumber } : { isDraft: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    const version = post?.versions[0];
    if (!post || !version) {
      return null;
    }

    return {
      id: postId,
      content_type: 'post',
      content_id: postId,
      version_number: version.versionNumber,
      title: version.title,
      slug: post.slug,
      status: post.status.toLowerCase(),
      fields: {
        title: version.title,
        body: version.body,
        summary: version.summary,
        featured_image: version.featuredImage,
        featured_image_alt: version.featuredImageAlt,
        seo_title: version.seoTitle,
        seo_description: version.seoDescription,
        author: {
          first_name: post.author.firstName,
          last_name: post.author.lastName,
          slug: post.author.slug,
        },
      },
      metadata: {
        content_type: 'post',
        slug: post.slug,
        status: post.status.toLowerCase(),
        locale: version.locale,
        last_modified: version.createdAt.toISOString(),
        version_number: version.versionNumber,
      },
      preview: {
        title: null,
        message: null,
        created_by: { id: '', name: '' },
        expires_at: null,
      },
    };
  }

  private async getCollectionItemContent(
    itemId: string,
    versionNumber?: number | null
  ): Promise<PreviewContentResponse | null> {
    const item = await prisma.collectionItem.findUnique({
      where: { id: itemId },
      include: {
        collection: true,
        versions: {
          where: versionNumber ? { versionNumber } : { isDraft: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    const version = item?.versions[0];
    if (!item || !version) {
      return null;
    }
    const fields = version.fields as Record<string, unknown>;

    return {
      id: itemId,
      content_type: 'collection_item',
      content_id: itemId,
      version_number: version.versionNumber,
      title: (fields.title as string) || (fields.name as string) || `Item ${item.numericId}`,
      slug: `${item.collection.key}/${item.numericId}`,
      status: item.status.toLowerCase(),
      fields,
      metadata: {
        content_type: 'collection_item',
        collection: item.collection.name,
        slug: `${item.collection.key}/${item.numericId}`,
        status: item.status.toLowerCase(),
        locale: version.locale,
        last_modified: version.createdAt.toISOString(),
        version_number: version.versionNumber,
      },
      preview: {
        title: null,
        message: null,
        created_by: { id: '', name: '' },
        expires_at: null,
      },
    };
  }

  private formatPreviewLinkResponse(previewLink: {
    id: string;
    token: string;
    accessType: PreviewAccessType;
    allowedEmails: string[];
    expiresAt: Date | null;
    versionNumber: number | null;
    workflowStageId: string | null;
    title: string | null;
    message: string | null;
    viewCount: number;
    lastViewedAt: Date | null;
    createdAt: Date;
    createdBy: { id: string; name: string; email: string };
  }): PreviewLinkResponse {
    return {
      id: previewLink.id,
      preview_url: `${PREVIEW_BASE_URL}/${previewLink.token}`,
      access_type: accessTypeFromDb(previewLink.accessType),
      allowed_emails: previewLink.allowedEmails,
      expires_at: previewLink.expiresAt?.toISOString() || null,
      version_number: previewLink.versionNumber,
      workflow_stage_id: previewLink.workflowStageId,
      title: previewLink.title,
      message: previewLink.message,
      view_count: previewLink.viewCount,
      last_viewed_at: previewLink.lastViewedAt?.toISOString() || null,
      created_at: previewLink.createdAt.toISOString(),
      created_by: {
        id: previewLink.createdBy.id,
        name: previewLink.createdBy.name,
        email: previewLink.createdBy.email,
      },
    };
  }

  private formatPreviewLinkDetailResponse(previewLink: {
    id: string;
    token: string;
    accessType: PreviewAccessType;
    allowedEmails: string[];
    expiresAt: Date | null;
    versionNumber: number | null;
    workflowStageId: string | null;
    title: string | null;
    message: string | null;
    viewCount: number;
    lastViewedAt: Date | null;
    createdAt: Date;
    createdBy: { id: string; name: string; email: string };
    views: Array<{
      viewerEmail: string | null;
      viewerUser: { id: string; name: string } | null;
      viewedAt: Date;
      feedback: PreviewFeedback | null;
      feedbackComment: string | null;
    }>;
  }): PreviewLinkDetailResponse {
    return {
      ...this.formatPreviewLinkResponse(previewLink),
      views: previewLink.views.map(
        (view): PreviewViewResponse => ({
          viewer_email: view.viewerEmail,
          viewer_user: view.viewerUser
            ? {
                id: view.viewerUser.id,
                name: view.viewerUser.name,
              }
            : undefined,
          viewed_at: view.viewedAt.toISOString(),
          feedback: feedbackFromDb(view.feedback),
          feedback_comment: view.feedbackComment,
        })
      ),
    };
  }
}

export const previewService = new PreviewService();
