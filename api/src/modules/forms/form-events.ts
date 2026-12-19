/**
 * Form webhook events (spec 053). Each fires where the change happens; payloads use one envelope
 * (`FormWebhookEnvelope`) and carry answers only for subscriptions with include_answers.
 */
import type { FormSubmission } from '@prisma/client';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import type { FormWebhookEnvelope, WebhookEventString } from '../webhooks/webhooks.types.js';
import { actorInfo } from './actor.js';
import type { PipelineEvent } from './pipeline.js';

const service = new WebhooksService();

/** Timeline event type → webhook event and the field it changes. */
const TIMELINE_EVENTS: Record<string, { event: WebhookEventString; field?: string }> = {
  status_changed: { event: 'form.submission.status_changed', field: 'status' },
  disposition_set: { event: 'form.submission.disposition_set', field: 'disposition' },
  assigned: { event: 'form.submission.assigned', field: 'assignee' },
  review_requested: { event: 'form.submission.review_requested' },
  approved: { event: 'form.submission.approved' },
  rejected: { event: 'form.submission.rejected' },
  // Spec 068: a step that ended with one of its own outcomes, and a response sent back to the respondent
  decided: { event: 'form.submission.decided', field: 'decision' },
  changes_requested: { event: 'form.submission.changes_requested' },
  note: { event: 'form.submission.note_added' },
  step_failed: { event: 'form.pipeline.step_failed' },
};

export type FormRef = { id: string; key: string; name: string };
export type SubmissionRef = Pick<FormSubmission, 'id' | 'status' | 'disposition' | 'assignee' | 'tags' | 'score' | 'createdAt' | 'answers' | 'hidden'>;

export function envelope(
  event: WebhookEventString | 'form.pipeline.webhook',
  form: FormRef,
  submission: Omit<SubmissionRef, 'answers' | 'hidden'> | null,
  change: FormWebhookEnvelope['change'],
  actor: string,
  now = new Date()
): FormWebhookEnvelope {
  return {
    event,
    occurred_at: now.toISOString(),
    form: { id: form.id, key: form.key, name: form.name },
    submission: submission
      ? {
          id: submission.id,
          status: submission.status,
          disposition: submission.disposition,
          assignee: submission.assignee,
          tags: submission.tags,
          score: submission.score,
          created: submission.createdAt.toISOString(),
        }
      : null,
    change,
    actor: actorInfo(actor),
  };
}

/** Queue one form event; never fails the caller and never waits long for the queue. */
export async function emitFormWebhook(
  organizationId: string,
  event: WebhookEventString,
  form: FormRef,
  submission: SubmissionRef | null,
  change: FormWebhookEnvelope['change'],
  actor: string
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      service.triggerForm(
        organizationId,
        event,
        envelope(event, form, submission, change, actor),
        submission ? { answers: submission.answers, hidden: submission.hidden } : null
      ),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('webhook queue timeout')), 3000);
      }),
    ]);
  } catch {
    // A webhook problem never fails a form operation
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The webhook events for timeline events (pipeline runs, Admin changes, notes, reviews). */
export async function emitTimelineWebhooks(
  organizationId: string,
  form: FormRef,
  submission: SubmissionRef,
  events: PipelineEvent[],
  actor: string
): Promise<void> {
  for (const e of events) {
    const m = TIMELINE_EVENTS[e.type];
    if (!m) continue;
    const ended = e.type === 'approved' || e.type === 'rejected' || e.type === 'decided';
    const decision = { field: 'decision', from: null, to: (e.data.outcome ?? (e.type === 'approved' ? 'approve' : 'reject')) as string };
    const change = ended ? decision : m.field ? { field: m.field, from: e.data.from ?? null, to: e.data.to ?? null } : null;
    // Pipeline review decisions carry the reviewer as their actor
    const who = (ended || e.type === 'changes_requested') && typeof e.data.actor === 'string' ? e.data.actor : actor;
    await emitFormWebhook(organizationId, m.event, form, submission, e.type === 'approved' || e.type === 'rejected' ? null : change, who);
    // Spec 068: `decided` is sent whenever a review step ends, whatever the outcome, with the outcome as the change
    if (e.type === 'approved' || e.type === 'rejected') await emitFormWebhook(organizationId, 'form.submission.decided', form, submission, decision, who);
  }
}
