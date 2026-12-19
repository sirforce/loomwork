import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { assertOutboundUrlAllowed, OutboundRequestError } from '../../shared/net/index.js';
import { checkWebhookDestination } from '../../shared/net/webhook-policy.js';
import {
  type WebhookEventString,
  type WebhookListItem,
  type WebhookDetail,
  type DeliveryPaginatedResult,
  type CreateWebhookInput,
  type UpdateWebhookInput,
  type WebhookPayload,
  type FormWebhookEnvelope,
  eventStringsToPrisma,
  formatWebhookListItem,
  formatWebhookDetail,
  formatWebhookDelivery,
  EVENT_TO_ALL_EVENT,
  EVENT_STRING_TO_PRISMA,
} from './webhooks.types.js';
import { getWebhookQueue } from '../../jobs/webhooks/webhook.queue.js';

const MAX_CONSECUTIVE_FAILURES = 10;

export class WebhooksService {
  /**
   * List all webhooks for an organization
   */
  async list(organizationId: string): Promise<WebhookListItem[]> {
    const webhooks = await prisma.webhook.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          where: { deliveredAt: { not: null } },
        },
      },
    });

    return webhooks.map(formatWebhookListItem);
  }

  /**
   * Get a single webhook by ID
   */
  async get(organizationId: string, webhookId: string): Promise<WebhookDetail> {
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: webhookId,
        organizationId,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook not found');
    }

    return formatWebhookDetail(webhook);
  }

  /**
   * Create a new webhook
   */
  async create(organizationId: string, input: CreateWebhookInput): Promise<WebhookDetail> {
    await this.assertUrl(input.url);
    const webhook = await prisma.webhook.create({
      data: {
        organizationId,
        name: input.name,
        url: input.url,
        events: eventStringsToPrisma(input.events),
        secret: input.secret ?? null,
        isActive: true,
        includeAnswers: input.include_answers ?? false,
      },
    });

    return formatWebhookDetail(webhook);
  }

  /**
   * Update a webhook
   */
  async update(
    organizationId: string,
    webhookId: string,
    input: UpdateWebhookInput
  ): Promise<WebhookDetail> {
    const existing = await prisma.webhook.findFirst({
      where: {
        id: webhookId,
        organizationId,
      },
    });

    if (!existing) {
      throw ApiError.notFound('Webhook not found');
    }

    if (input.url !== undefined) await this.assertUrl(input.url);

    const webhook = await prisma.webhook.update({
      where: { id: webhookId },
      data: {
        name: input.name ?? existing.name,
        url: input.url ?? existing.url,
        events: input.events ? eventStringsToPrisma(input.events) : existing.events,
        secret: input.secret !== undefined ? input.secret : existing.secret,
        isActive: input.is_active ?? existing.isActive,
        includeAnswers: input.include_answers ?? existing.includeAnswers,
      },
    });

    return formatWebhookDetail(webhook);
  }

  /** Refuse a URL webhooks may not call (https and the host list, see webhook-policy.ts) or the outbound guard would block. */
  private async assertUrl(url: string): Promise<void> {
    try {
      checkWebhookDestination(url);
      await assertOutboundUrlAllowed(url);
    } catch (err) {
      if (err instanceof OutboundRequestError) {
        throw ApiError.badRequest(
          err.code !== 'INVALID_URL'
            ? 'Destination not allowed'
            : err.message === 'Webhook URLs must use https'
              ? 'Invalid webhook URL: https is required'
              : 'Invalid webhook URL: only http and https are allowed'
        );
      }
      throw err;
    }
  }

  /**
   * Delete a webhook
   */
  async delete(organizationId: string, webhookId: string): Promise<void> {
    const existing = await prisma.webhook.findFirst({
      where: {
        id: webhookId,
        organizationId,
      },
    });

    if (!existing) {
      throw ApiError.notFound('Webhook not found');
    }

    await prisma.webhook.delete({
      where: { id: webhookId },
    });
  }

  /**
   * Get delivery history for a webhook
   */
  async getDeliveries(
    organizationId: string,
    webhookId: string,
    page: number,
    pageSize: number
  ): Promise<DeliveryPaginatedResult> {
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: webhookId,
        organizationId,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook not found');
    }

    const [deliveries, total] = await Promise.all([
      prisma.webhookDelivery.findMany({
        where: { webhookId },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.webhookDelivery.count({
        where: { webhookId },
      }),
    ]);

    return {
      meta: { count: total },
      data: deliveries.map(formatWebhookDelivery),
    };
  }

  /**
   * Send a test webhook
   */
  async test(
    organizationId: string,
    webhookId: string,
    event: WebhookEventString
  ): Promise<{ message: string }> {
    const webhook = await prisma.webhook.findFirst({
      where: {
        id: webhookId,
        organizationId,
      },
    });

    if (!webhook) {
      throw ApiError.notFound('Webhook not found');
    }

    // Generate test payload based on event type
    const testPayload = this.generateTestPayload(event);

    // Queue the delivery
    const queue = getWebhookQueue();
    await queue.add('deliver', {
      webhookId: webhook.id,
      event,
      payload: testPayload,
      isTest: true,
    });

    return { message: 'Test webhook queued for delivery' };
  }

  /**
   * Trigger webhooks for an event
   */
  async trigger(
    organizationId: string,
    event: WebhookEventString,
    data: unknown
  ): Promise<void> {
    // Get the "all" event for this category (if applicable)
    const allEvent = EVENT_TO_ALL_EVENT[event];
    const prismaEvent = EVENT_STRING_TO_PRISMA[event];
    const prismaAllEvent = allEvent ? EVENT_STRING_TO_PRISMA[allEvent] : null;

    // Find webhooks subscribed to this event or the "all" event
    const webhooks = await prisma.webhook.findMany({
      where: {
        organizationId,
        isActive: true,
        events: {
          hasSome: prismaAllEvent ? [prismaEvent, prismaAllEvent] : [prismaEvent],
        },
      },
    });

    if (webhooks.length === 0) {
      return;
    }

    const payload: WebhookPayload = {
      event,
      timestamp: new Date().toISOString(),
      data,
    };

    // Queue delivery for each webhook
    const queue = getWebhookQueue();
    for (const webhook of webhooks) {
      await queue.add('deliver', {
        webhookId: webhook.id,
        event,
        payload,
        isTest: false,
      });
    }
  }

  /**
   * Trigger a form event (spec 053). The payload is the form envelope; the respondent's answers are added only
   * for subscriptions that opted in with include_answers, because answers are personal data.
   */
  async triggerForm(
    organizationId: string,
    event: WebhookEventString,
    envelope: FormWebhookEnvelope,
    answers?: { answers: unknown; hidden: unknown } | null
  ): Promise<number> {
    const prismaEvent = EVENT_STRING_TO_PRISMA[event];
    const webhooks = await prisma.webhook.findMany({
      where: { organizationId, isActive: true, events: { hasSome: [prismaEvent, 'FORM_ALL'] } },
    });
    if (webhooks.length === 0) return 0;
    const queue = getWebhookQueue();
    for (const webhook of webhooks) {
      const withAnswers = webhook.includeAnswers && answers && envelope.submission;
      const payload = {
        ...envelope,
        timestamp: envelope.occurred_at,
        ...(withAnswers && { submission: { ...envelope.submission!, answers: answers.answers, hidden: answers.hidden } }),
      } as unknown as WebhookPayload;
      await queue.add('deliver', { webhookId: webhook.id, event, payload, isTest: false });
    }
    return webhooks.length;
  }

  /**
   * Record delivery result
   */
  async recordDelivery(
    webhookId: string,
    event: string,
    payload: WebhookPayload,
    statusCode: number | null,
    attempts: number,
    error: string | null,
    delivered: boolean
  ): Promise<void> {
    await prisma.webhookDelivery.create({
      data: {
        webhookId,
        event,
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the compiler needs it; the rule misjudges this expression
        payload: payload as object,
        statusCode,
        response: error,
        attempts,
        deliveredAt: delivered ? new Date() : null,
      },
    });

    // Check for consecutive failures and disable webhook if threshold reached
    if (!delivered) {
      const recentDeliveries = await prisma.webhookDelivery.findMany({
        where: { webhookId },
        orderBy: { createdAt: 'desc' },
        take: MAX_CONSECUTIVE_FAILURES,
      });

      const allFailed = recentDeliveries.length >= MAX_CONSECUTIVE_FAILURES &&
        recentDeliveries.every((d) => d.deliveredAt === null);

      if (allFailed) {
        await prisma.webhook.update({
          where: { id: webhookId },
          data: { isActive: false },
        });
      }
    }
  }

  /**
   * Generate test payload for a given event type
   */
  private generateTestPayload(event: WebhookEventString): WebhookPayload {
    const timestamp = new Date().toISOString();
    let data: unknown;

    if (event.startsWith('page.')) {
      data = {
        slug: 'test-page',
        page_type: 'landing-pages',
        status: event.includes('deleted') ? 'deleted' : 'published',
        published_at: timestamp,
        updated_at: timestamp,
        locale: 'en',
        fields: {
          title: 'Test Page',
          description: 'This is a test webhook payload',
        },
      };
    } else if (event.startsWith('post.')) {
      data = {
        slug: 'test-post',
        title: 'Test Blog Post',
        status: event.includes('deleted') ? 'deleted' : 'published',
        published_at: timestamp,
        author: {
          slug: 'test-author',
          name: 'Test Author',
        },
        categories: [{ slug: 'test-category', name: 'Test Category' }],
        tags: [{ slug: 'test-tag', name: 'Test Tag' }],
      };
    } else if (event.startsWith('collection_item.')) {
      data = {
        id: 12345,
        collection_key: 'test-collection',
        status: event.includes('deleted') ? 'deleted' : 'published',
        published_at: timestamp,
        locale: 'en',
        fields: {
          name: 'Test Item',
          value: 'This is a test collection item',
        },
      };
    } else if (event === 'media.video_uploaded') {
      data = {
        id: 'media-test-123',
        filename: 'test-video.mp4',
        url: 'https://example.com/test-video.mp4',
        duration: 120.5,
      };
    } else if (event.startsWith('form.submission.')) {
      data = {
        id: 'submission-test-123',
        form: { id: 'form-test-123', key: 'contact', name: 'Contact' },
        version: 1,
        status: 'new',
        disposition: null,
        assignee: null,
        tags: [],
        score: 0,
        answers: { name: 'Test Person', email: 'test@example.com', message: 'This is a test submission' },
        created_at: timestamp,
      };
    } else {
      data = { message: 'Test webhook payload' };
    }

    return {
      event,
      timestamp,
      data,
    };
  }
}
