import type { FastifyInstance } from 'fastify';
import { previewService } from './preview.service.js';
import type { ContentType } from '@prisma/client';
import type {
  CreatePreviewLinkInput,
  SubmitFeedbackInput,
  VerifyEmailInput,
  VerifyCodeInput,
} from './preview.types.js';

// =============================================================================
// Request Types
// =============================================================================

interface ContentParams {
  contentType: string;
  contentId: string;
}

interface PreviewParams {
  previewId: string;
}

interface TokenParams {
  token: string;
}

interface ListQuery {
  include_expired?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

function parseContentType(type: string): ContentType {
  const map: Record<string, ContentType> = {
    page: 'PAGE',
    pages: 'PAGE',
    post: 'POST',
    posts: 'POST',
    collection_item: 'COLLECTION_ITEM',
    collection_items: 'COLLECTION_ITEM',
  };
  const result = map[type.toLowerCase()];
  if (!result) {
    throw new Error(`Invalid content type: ${type}`);
  }
  return result;
}

// =============================================================================
// Route Registration
// =============================================================================

export async function previewRoutes(fastify: FastifyInstance): Promise<void> {
  // =============================================================================
  // Admin Routes (require authentication)
  // =============================================================================

  /**
   * Create a preview link
   */
  fastify.post<{
        Params: ContentParams;
        Body: CreatePreviewLinkInput;
      }>(
    '/v2/content/:contentType/:contentId/preview/',
    async (
      request,
      reply
    ) => {
      const { organization, user } = request;
      const { contentType, contentId } = request.params;

      if (!user) {
        return reply.status(401).send({ error: 'User authentication required' });
      }

      const previewLink = await previewService.createPreviewLink(
        organization!.id,
        parseContentType(contentType),
        contentId,
        user.id,
        request.body
      );

      return reply.status(201).send({ data: previewLink });
    }
  );

  /**
   * List preview links for content
   */
  fastify.get<{
        Params: ContentParams;
        Querystring: ListQuery;
      }>(
    '/v2/content/:contentType/:contentId/preview/',
    async (
      request,
      reply
    ) => {
      const { organization } = request;
      const { contentType, contentId } = request.params;
      const { include_expired } = request.query;

      const previewLinks = await previewService.listPreviewLinks(
        organization!.id,
        parseContentType(contentType),
        contentId,
        { includeExpired: include_expired === 'true' }
      );

      return reply.send({ data: previewLinks });
    }
  );

  /**
   * Get a preview link by ID (with view details)
   */
  fastify.get<{ Params: PreviewParams }>(
    '/v2/preview/:previewId/',
    async (request, reply) => {
      const { organization } = request;
      const { previewId } = request.params;

      const previewLink = await previewService.getPreviewLink(organization!.id, previewId);

      if (!previewLink) {
        return reply.status(404).send({ error: 'Preview link not found' });
      }

      return reply.send({ data: previewLink });
    }
  );

  /**
   * Delete/revoke a preview link
   */
  fastify.delete<{ Params: PreviewParams }>(
    '/v2/preview/:previewId/',
    async (request, reply) => {
      const { organization, user } = request;
      const { previewId } = request.params;

      if (!user && !request.writeToken) {
        return reply.status(401).send({ error: 'Write access required' });
      }

      await previewService.deletePreviewLink(organization!.id, previewId);

      return reply.status(204).send();
    }
  );

  // =============================================================================
  // Public Routes (no authentication required for public previews)
  // =============================================================================

  /**
   * Access a preview (public route)
   */
  fastify.get<{ Params: TokenParams }>(
    '/preview/:token',
    async (request, reply) => {
      const { token } = request.params;
      const viewerEmail = request.headers['x-viewer-email'] as string | undefined;
      const viewerUserId = request.user?.id;
      const viewerIp = request.ip;

      // Check access
      const accessResult = await previewService.checkAccess(token, viewerEmail, viewerUserId);

      if (!accessResult.allowed) {
        if (accessResult.requiresVerification) {
          return reply.status(403).send({
            error: accessResult.reason,
            requires_verification: true,
          });
        }
        return reply.status(403).send({ error: accessResult.reason });
      }

      // Record view
      await previewService.recordView(token, viewerEmail, viewerUserId, viewerIp);

      // Get content
      const content = await previewService.getPreviewContent(token);

      if (!content) {
        return reply.status(404).send({ error: 'Content not found' });
      }

      return reply.send({ data: content });
    }
  );

  /**
   * Request email verification code
   */
  fastify.post<{
        Params: TokenParams;
        Body: VerifyEmailInput;
      }>(
    '/preview/:token/verify-email/',
    async (
      request,
      reply
    ) => {
      const { token } = request.params;
      const { email } = request.body;

      await previewService.sendVerificationCode(token, email);

      return reply.send({
        message: 'Verification code sent',
        email,
      });
    }
  );

  /**
   * Verify email code
   */
  fastify.post<{
        Params: TokenParams;
        Body: VerifyCodeInput;
      }>(
    '/preview/:token/verify-code/',
    async (
      request,
      reply
    ) => {
      const { token } = request.params;
      const { email, code } = request.body;

      const valid = await previewService.verifyCode(token, email, code);

      if (!valid) {
        return reply.status(400).send({
          valid: false,
          error: 'Invalid or expired code',
        });
      }

      // Generate a simple session token for subsequent requests
      const sessionToken = `${token}:${Buffer.from(email.toLowerCase()).toString('base64')}`;

      return reply.send({
        valid: true,
        session_token: sessionToken,
      });
    }
  );

  /**
   * Submit feedback
   */
  fastify.post<{
        Params: TokenParams;
        Body: SubmitFeedbackInput;
      }>(
    '/preview/:token/feedback/',
    async (
      request,
      reply
    ) => {
      const { token } = request.params;
      const viewerEmail = request.headers['x-viewer-email'] as string | undefined;
      const viewerUserId = request.user?.id;

      await previewService.submitFeedback(token, viewerEmail, viewerUserId, request.body);

      return reply.send({
        status: 'feedback_recorded',
        feedback: request.body.feedback,
      });
    }
  );
}
