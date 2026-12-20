import type { Webhook, WebhookDelivery, WebhookEvent as PrismaWebhookEvent } from '@prisma/client';

/**
 * Webhook event string format (API format)
 */
export type WebhookEventString =
  | 'page.published'
  | 'page.draft'
  | 'page.unpublished'
  | 'page.deleted'
  | 'page.all'
  | 'post.published'
  | 'post.draft'
  | 'post.deleted'
  | 'post.all'
  | 'collection_item.published'
  | 'collection_item.draft'
  | 'collection_item.unpublished'
  | 'collection_item.deleted'
  | 'collection_item.all'
  | 'media.video_uploaded'
  | 'workflow.started'
  | 'workflow.stage_changed'
  | 'workflow.approved'
  | 'workflow.rejected'
  | 'workflow.cancelled'
  | 'workflow.all'
  | 'form.submission.created'
  | 'form.submission.updated'
  | 'form.submission.status_changed'
  | 'form.submission.disposition_set'
  | 'form.submission.assigned'
  | 'form.submission.review_requested'
  | 'form.submission.approved'
  | 'form.submission.rejected'
  | 'form.submission.decided'
  | 'form.submission.changes_requested'
  | 'form.submission.note_added'
  | 'form.pipeline.step_failed'
  | 'form.published'
  | 'form.closed'
  | 'form.all'
  | 'order.created'
  | 'order.paid'
  | 'order.failed'
  | 'order.refunded'
  | 'order.canceled'
  | 'order.fulfilled'
  | 'order.all'
  | 'note.created'
  | 'note.resolved'
  | 'note.all'
  | 'environment.synced';

/**
 * Map API event strings to Prisma enum values
 */
export const EVENT_STRING_TO_PRISMA: Record<WebhookEventString, PrismaWebhookEvent> = {
  'page.published': 'PAGE_PUBLISHED',
  'page.draft': 'PAGE_DRAFT',
  'page.unpublished': 'PAGE_UNPUBLISHED',
  'page.deleted': 'PAGE_DELETED',
  'page.all': 'PAGE_ALL',
  'post.published': 'POST_PUBLISHED',
  'post.draft': 'POST_DRAFT',
  'post.deleted': 'POST_DELETED',
  'post.all': 'POST_ALL',
  'collection_item.published': 'COLLECTION_ITEM_PUBLISHED',
  'collection_item.draft': 'COLLECTION_ITEM_DRAFT',
  'collection_item.unpublished': 'COLLECTION_ITEM_UNPUBLISHED',
  'collection_item.deleted': 'COLLECTION_ITEM_DELETED',
  'collection_item.all': 'COLLECTION_ITEM_ALL',
  'media.video_uploaded': 'MEDIA_VIDEO_UPLOADED',
  'workflow.started': 'WORKFLOW_STARTED',
  'workflow.stage_changed': 'WORKFLOW_STAGE_CHANGED',
  'workflow.approved': 'WORKFLOW_APPROVED',
  'workflow.rejected': 'WORKFLOW_REJECTED',
  'workflow.cancelled': 'WORKFLOW_CANCELLED',
  'workflow.all': 'WORKFLOW_ALL',
  'form.submission.created': 'FORM_SUBMISSION_CREATED',
  'form.submission.updated': 'FORM_SUBMISSION_UPDATED',
  'form.submission.status_changed': 'FORM_SUBMISSION_STATUS_CHANGED',
  'form.submission.disposition_set': 'FORM_SUBMISSION_DISPOSITION_SET',
  'form.submission.assigned': 'FORM_SUBMISSION_ASSIGNED',
  'form.submission.review_requested': 'FORM_SUBMISSION_REVIEW_REQUESTED',
  'form.submission.approved': 'FORM_SUBMISSION_APPROVED',
  'form.submission.rejected': 'FORM_SUBMISSION_REJECTED',
  'form.submission.decided': 'FORM_SUBMISSION_DECIDED',
  'form.submission.changes_requested': 'FORM_SUBMISSION_CHANGES_REQUESTED',
  'form.submission.note_added': 'FORM_SUBMISSION_NOTE_ADDED',
  'form.pipeline.step_failed': 'FORM_PIPELINE_STEP_FAILED',
  'form.published': 'FORM_PUBLISHED',
  'form.closed': 'FORM_CLOSED',
  'form.all': 'FORM_ALL',
  'order.created': 'ORDER_CREATED',
  'order.paid': 'ORDER_PAID',
  'order.failed': 'ORDER_FAILED',
  'order.refunded': 'ORDER_REFUNDED',
  'order.canceled': 'ORDER_CANCELED',
  'order.fulfilled': 'ORDER_FULFILLED',
  'order.all': 'ORDER_ALL',
  'note.created': 'NOTE_CREATED',
  'note.resolved': 'NOTE_RESOLVED',
  'note.all': 'NOTE_ALL',
  'environment.synced': 'ENVIRONMENT_SYNCED',
};

/**
 * Map Prisma enum values to API event strings.
 * Scheduling enum values have no API event string yet, hence Partial.
 */
export const PRISMA_TO_EVENT_STRING: Partial<Record<PrismaWebhookEvent, WebhookEventString>> = {
  PAGE_PUBLISHED: 'page.published',
  PAGE_DRAFT: 'page.draft',
  PAGE_UNPUBLISHED: 'page.unpublished',
  PAGE_DELETED: 'page.deleted',
  PAGE_ALL: 'page.all',
  POST_PUBLISHED: 'post.published',
  POST_DRAFT: 'post.draft',
  POST_DELETED: 'post.deleted',
  POST_ALL: 'post.all',
  COLLECTION_ITEM_PUBLISHED: 'collection_item.published',
  COLLECTION_ITEM_DRAFT: 'collection_item.draft',
  COLLECTION_ITEM_UNPUBLISHED: 'collection_item.unpublished',
  COLLECTION_ITEM_DELETED: 'collection_item.deleted',
  COLLECTION_ITEM_ALL: 'collection_item.all',
  MEDIA_VIDEO_UPLOADED: 'media.video_uploaded',
  WORKFLOW_STARTED: 'workflow.started',
  WORKFLOW_STAGE_CHANGED: 'workflow.stage_changed',
  WORKFLOW_APPROVED: 'workflow.approved',
  WORKFLOW_REJECTED: 'workflow.rejected',
  WORKFLOW_CANCELLED: 'workflow.cancelled',
  WORKFLOW_ALL: 'workflow.all',
  FORM_SUBMISSION_CREATED: 'form.submission.created',
  FORM_SUBMISSION_UPDATED: 'form.submission.updated',
  FORM_SUBMISSION_STATUS_CHANGED: 'form.submission.status_changed',
  FORM_SUBMISSION_DISPOSITION_SET: 'form.submission.disposition_set',
  FORM_SUBMISSION_ASSIGNED: 'form.submission.assigned',
  FORM_SUBMISSION_REVIEW_REQUESTED: 'form.submission.review_requested',
  FORM_SUBMISSION_APPROVED: 'form.submission.approved',
  FORM_SUBMISSION_REJECTED: 'form.submission.rejected',
  FORM_SUBMISSION_DECIDED: 'form.submission.decided',
  FORM_SUBMISSION_CHANGES_REQUESTED: 'form.submission.changes_requested',
  FORM_SUBMISSION_NOTE_ADDED: 'form.submission.note_added',
  FORM_PIPELINE_STEP_FAILED: 'form.pipeline.step_failed',
  FORM_PUBLISHED: 'form.published',
  FORM_CLOSED: 'form.closed',
  FORM_ALL: 'form.all',
  ORDER_CREATED: 'order.created',
  ORDER_PAID: 'order.paid',
  ORDER_FAILED: 'order.failed',
  ORDER_REFUNDED: 'order.refunded',
  ORDER_CANCELED: 'order.canceled',
  ORDER_FULFILLED: 'order.fulfilled',
  ORDER_ALL: 'order.all',
  NOTE_CREATED: 'note.created',
  NOTE_RESOLVED: 'note.resolved',
  NOTE_ALL: 'note.all',
  ENVIRONMENT_SYNCED: 'environment.synced',
};

/**
 * Map specific events to their "all" category event
 */
export const EVENT_TO_ALL_EVENT: Partial<Record<WebhookEventString, WebhookEventString>> = {
  'page.published': 'page.all',
  'page.draft': 'page.all',
  'page.unpublished': 'page.all',
  'page.deleted': 'page.all',
  'post.published': 'post.all',
  'post.draft': 'post.all',
  'post.deleted': 'post.all',
  'collection_item.published': 'collection_item.all',
  'collection_item.draft': 'collection_item.all',
  'collection_item.unpublished': 'collection_item.all',
  'collection_item.deleted': 'collection_item.all',
  'workflow.started': 'workflow.all',
  'workflow.stage_changed': 'workflow.all',
  'workflow.approved': 'workflow.all',
  'workflow.rejected': 'workflow.all',
  'workflow.cancelled': 'workflow.all',
  'form.submission.created': 'form.all',
  'form.submission.updated': 'form.all',
  'form.submission.status_changed': 'form.all',
  'form.submission.disposition_set': 'form.all',
  'form.submission.assigned': 'form.all',
  'form.submission.review_requested': 'form.all',
  'form.submission.approved': 'form.all',
  'form.submission.rejected': 'form.all',
  'form.submission.decided': 'form.all',
  'form.submission.changes_requested': 'form.all',
  'form.submission.note_added': 'form.all',
  'form.pipeline.step_failed': 'form.all',
  'form.published': 'form.all',
  'form.closed': 'form.all',
  'order.created': 'order.all',
  'order.paid': 'order.all',
  'order.failed': 'order.all',
  'order.refunded': 'order.all',
  'order.canceled': 'order.all',
  'order.fulfilled': 'order.all',
  'note.created': 'note.all',
  'note.resolved': 'note.all',
};

/**
 * All valid webhook event strings
 */
export const VALID_EVENTS: WebhookEventString[] = Object.keys(EVENT_STRING_TO_PRISMA) as WebhookEventString[];

/**
 * Webhook response format for list endpoints
 */
export interface WebhookListItem {
  id: string;
  name: string;
  url: string;
  events: WebhookEventString[];
  is_active: boolean;
  /** Form events: include the respondent's answers (personal data; off by default). */
  include_answers: boolean;
  last_delivery_at: string | null;
  created_at: string;
}

/**
 * Webhook response format for single item
 */
export interface WebhookDetail extends WebhookListItem {
  updated_at: string;
}

/**
 * Webhook delivery response format
 */
export interface WebhookDeliveryItem {
  id: string;
  event: string;
  status_code: number | null;
  response_time_ms: number | null;
  attempts: number;
  error: string | null;
  delivered_at: string | null;
  created_at: string;
}

/**
 * Paginated delivery result
 */
export interface DeliveryPaginatedResult {
  meta: {
    count: number;
  };
  data: WebhookDeliveryItem[];
}

/**
 * Create webhook input
 */
export interface CreateWebhookInput {
  name: string;
  url: string;
  events: WebhookEventString[];
  secret?: string | undefined;
  include_answers?: boolean | undefined;
}

/**
 * Update webhook input
 */
export interface UpdateWebhookInput {
  name?: string | undefined;
  url?: string | undefined;
  events?: WebhookEventString[] | undefined;
  secret?: string | undefined;
  is_active?: boolean | undefined;
  include_answers?: boolean | undefined;
}

/**
 * Webhook payload base
 */
export interface WebhookPayload {
  event: WebhookEventString;
  timestamp: string;
  data: unknown;
}

/**
 * Page webhook payload data
 */
export interface PageWebhookData {
  slug: string;
  page_type: string;
  status: string;
  published_at: string | null;
  updated_at: string;
  locale: string;
  fields: Record<string, unknown>;
}

/**
 * Post webhook payload data
 */
export interface PostWebhookData {
  slug: string;
  title: string;
  status: string;
  published_at: string | null;
  author: {
    slug: string;
    name: string;
  };
  categories: Array<{ slug: string; name: string }>;
  tags: Array<{ slug: string; name: string }>;
}

/**
 * Collection item webhook payload data
 */
export interface CollectionItemWebhookData {
  id: number;
  collection_key: string;
  status: string;
  published_at: string | null;
  locale: string;
  fields: Record<string, unknown>;
}

/**
 * Convert events from API format to Prisma format
 */
export function eventStringsToPrisma(events: WebhookEventString[]): PrismaWebhookEvent[] {
  return events.map((e) => EVENT_STRING_TO_PRISMA[e]);
}

/**
 * Convert events from Prisma format to API format
 */
export function prismaToEventStrings(events: PrismaWebhookEvent[]): WebhookEventString[] {
  // Cast: webhooks are only created via eventStringsToPrisma, so stored events
  // are always ones that map back to an API event string.
  return events.map((e) => PRISMA_TO_EVENT_STRING[e]) as WebhookEventString[];
}

/**
 * Format webhook for list response
 */
export function formatWebhookListItem(
  webhook: Webhook & { deliveries?: WebhookDelivery[] }
): WebhookListItem {
  const lastDelivery = webhook.deliveries?.[0];

  return {
    id: webhook.id,
    name: webhook.name,
    url: webhook.url,
    events: prismaToEventStrings(webhook.events),
    is_active: webhook.isActive,
    include_answers: webhook.includeAnswers,
    last_delivery_at: lastDelivery?.deliveredAt?.toISOString() ?? null,
    created_at: webhook.createdAt.toISOString(),
  };
}

/**
 * Format webhook for detail response
 */
export function formatWebhookDetail(webhook: Webhook): WebhookDetail {
  return {
    id: webhook.id,
    name: webhook.name,
    url: webhook.url,
    events: prismaToEventStrings(webhook.events),
    is_active: webhook.isActive,
    include_answers: webhook.includeAnswers,
    last_delivery_at: null,
    created_at: webhook.createdAt.toISOString(),
    updated_at: webhook.updatedAt.toISOString(),
  };
}

/**
 * Format webhook delivery for response
 */
export function formatWebhookDelivery(delivery: WebhookDelivery): WebhookDeliveryItem {
  return {
    id: delivery.id,
    event: delivery.event,
    status_code: delivery.statusCode,
    response_time_ms: null, // We'll add this to the schema if needed
    attempts: delivery.attempts,
    error: delivery.response,
    delivered_at: delivery.deliveredAt?.toISOString() ?? null,
    created_at: delivery.createdAt.toISOString(),
  };
}

/**
 * Validate event strings
 */
export function isValidEvent(event: string): event is WebhookEventString {
  return VALID_EVENTS.includes(event as WebhookEventString);
}

/**
 * Validate array of event strings
 */
export function areValidEvents(events: string[]): events is WebhookEventString[] {
  return events.every(isValidEvent);
}

/**
 * Form events (spec 053): the envelope every form webhook carries. `submission` is null for form-level events
 * (form.published, form.closed). Answers are added to `submission` only for subscriptions with include_answers.
 */
export interface FormWebhookEnvelope {
  event: string;
  occurred_at: string;
  form: { id: string; key: string; name: string };
  submission: {
    id: string;
    status: string;
    disposition: string | null;
    assignee: string | null;
    tags: string[];
    score: number | null;
    created: string;
  } | null;
  change: { field: string; from: unknown; to: unknown } | null;
  actor: { type: 'user' | 'api_key' | 'system' | 'respondent'; id: string | null; label: string };
}
