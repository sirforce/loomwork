/** Webhook events offered in the Admin UI, grouped by area. Must match the API's `WebhookEventString` (a test checks). */
export interface WebhookEventOption {
  value: string;
  label: string;
}

export const WEBHOOK_EVENT_GROUPS: { label: string; events: WebhookEventOption[] }[] = [
  {
    label: 'Pages',
    events: [
      { value: 'page.published', label: 'Page published' },
      { value: 'page.draft', label: 'Page draft saved' },
      { value: 'page.unpublished', label: 'Page unpublished' },
      { value: 'page.deleted', label: 'Page deleted' },
      { value: 'page.all', label: 'All page events' },
    ],
  },
  {
    label: 'Posts',
    events: [
      { value: 'post.published', label: 'Post published' },
      { value: 'post.draft', label: 'Post draft saved' },
      { value: 'post.deleted', label: 'Post deleted' },
      { value: 'post.all', label: 'All post events' },
    ],
  },
  {
    label: 'Collections',
    events: [
      { value: 'collection_item.published', label: 'Item published' },
      { value: 'collection_item.draft', label: 'Item draft saved' },
      { value: 'collection_item.unpublished', label: 'Item unpublished' },
      { value: 'collection_item.deleted', label: 'Item deleted' },
      { value: 'collection_item.all', label: 'All collection events' },
    ],
  },
  {
    label: 'Media',
    events: [{ value: 'media.video_uploaded', label: 'Video uploaded' }],
  },
  {
    label: 'Review workflow',
    events: [
      { value: 'workflow.started', label: 'Sent for review' },
      { value: 'workflow.stage_changed', label: 'Moved, returned or reassigned' },
      { value: 'workflow.approved', label: 'Approved and published' },
      { value: 'workflow.rejected', label: 'Rejected' },
      { value: 'workflow.cancelled', label: 'Review cancelled' },
      { value: 'workflow.all', label: 'All review events' },
    ],
  },
  {
    label: 'Forms',
    events: [
      { value: 'form.submission.created', label: 'Submission received' },
      { value: 'form.submission.updated', label: 'Submission updated' },
      { value: 'form.submission.status_changed', label: 'Status changed' },
      { value: 'form.submission.disposition_set', label: 'Disposition set' },
      { value: 'form.submission.assigned', label: 'Submission assigned' },
      { value: 'form.submission.review_requested', label: 'Review requested' },
      { value: 'form.submission.approved', label: 'Submission approved' },
      { value: 'form.submission.rejected', label: 'Submission rejected' },
      { value: 'form.submission.decided', label: 'Review decided (any outcome)' },
      { value: 'form.submission.changes_requested', label: 'Changes requested from the respondent' },
      { value: 'form.submission.note_added', label: 'Note added' },
      { value: 'form.pipeline.step_failed', label: 'Pipeline step failed' },
      { value: 'form.published', label: 'Form published' },
      { value: 'form.closed', label: 'Form closed' },
      { value: 'form.all', label: 'All form events' },
    ],
  },
  {
    label: 'Orders',
    events: [
      { value: 'order.created', label: 'Order created' },
      { value: 'order.paid', label: 'Order paid' },
      { value: 'order.failed', label: 'Payment failed' },
      { value: 'order.refunded', label: 'Order refunded' },
      { value: 'order.canceled', label: 'Order canceled' },
      { value: 'order.fulfilled', label: 'Order fulfilled' },
      { value: 'order.all', label: 'All order events' },
    ],
  },
  {
    label: 'Environments',
    events: [{ value: 'environment.synced', label: 'Content arrived by a sync from another environment' }],
  },
  {
    label: 'Review notes',
    events: [
      { value: 'note.created', label: 'Note added' },
      { value: 'note.resolved', label: 'Note resolved' },
      { value: 'note.all', label: 'All note events' },
    ],
  },
];

export const WEBHOOK_EVENTS: WebhookEventOption[] = WEBHOOK_EVENT_GROUPS.flatMap((g) => g.events);
