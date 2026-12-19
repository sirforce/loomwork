/** Human-readable timeline entries for submission events (spec 053). */
import type { SubmissionEvent } from './types';

const s = (v: unknown) => (v === undefined || v === null || v === '' ? '' : String(v));
const human = (v: unknown) => s(v).replace(/[_-]+/g, ' ');

export function describeEvent(e: SubmissionEvent): string {
  const d = e.data ?? {};
  switch (e.type) {
    case 'created':
      return 'Entry received';
    case 'routed':
      return d.step ? `Routed by ${s(d.step)}` : 'Routed';
    case 'email_sent':
      return `Email sent${d.to ? ` to ${Array.isArray(d.to) ? d.to.join(', ') : s(d.to)}` : ''}${d.subject ? `: “${s(d.subject)}”` : ''}`;
    case 'email_failed':
      return `Email failed${d.to ? ` to ${Array.isArray(d.to) ? d.to.join(', ') : s(d.to)}` : ''}${d.error ? ` (${s(d.error)})` : ''}`;
    case 'review_decided':
      return `${d.actor ? s(d.actor) : 'A reviewer'}${d.super_admin ? ' (super admin)' : ''} chose ${human(d.outcome)}${d.of && Number(d.of) > 1 ? ` (${s(d.decided)} of ${s(d.of)} have decided)` : ''}${d.comment ? `: ${s(d.comment)}` : ''}`;
    case 'decided':
      return `Review ended: ${d.label ? s(d.label) : human(d.outcome)}${d.comment ? ` (${s(d.comment)})` : ''}`;
    case 'changes_requested':
      return `Sent back to the respondent${d.round ? ` (round ${s(d.round)}${d.of ? ` of ${s(d.of)}` : ''})` : ''}${d.comment ? `: ${s(d.comment)}` : ''}`;
    case 'changes_not_sent':
      return `Could not be sent back to the respondent: ${s(d.reason)}`;
    case 'changes_limit_reached':
      return `Changes were asked for again, but this step has sent the response back ${s(d.rounds)} times already`;
    case 'resubmitted':
      return `The respondent sent the form again${d.round ? ` (round ${s(d.round)})` : ''}`;
    case 'review_held':
      return `Review held: ${s(d.reason)}. The environment's Admins were told`;
    case 'reviewers_unchecked':
      return 'The reviewers could not be checked against the team (the Admin UI could not be asked)';
    case 'hook_called':
      return `${d.hook ? `“${s(d.hook)}”` : 'A hook'} ${d.allow ? 'allowed' : 'refused'}${d.message ? `: ${s(d.message)}` : ''}`;
    case 'hook_failed':
      return `${d.hook ? `“${s(d.hook)}”` : 'A hook'} could not answer (${d.reason === 'timeout' ? 'no answer in time' : d.reason === 'missing' ? 'it does not exist here, or is switched off' : 'not a valid answer'}); counted as ${d.allow ? 'allowed' : 'refused'}`;
    case 'webhook_sent':
      return `Webhook sent${d.url ? ` to ${s(d.url)}` : ''}${d.status ? ` (${s(d.status)})` : ''}`;
    case 'status_changed':
      return `Status changed${d.from ? ` from ${human(d.from)}` : ''} to ${human(d.to ?? d.status)}`;
    case 'disposition_set':
      return d.to ?? d.disposition ? `Disposition set to ${human(d.to ?? d.disposition)}` : 'Disposition cleared';
    case 'assigned':
      return d.to ?? d.assignee ? `Assigned to ${s(d.to ?? d.assignee)}` : 'Unassigned';
    case 'tagged': {
      const added = Array.isArray(d.added) ? d.added : Array.isArray(d.tags) ? d.tags : [];
      const removed = Array.isArray(d.removed) ? d.removed : [];
      return [added.length && `Tagged ${added.map((t) => `#${t}`).join(' ')}`, removed.length && `Removed ${removed.map((t) => `#${t}`).join(' ')}`].filter(Boolean).join('; ') || 'Tags changed';
    }
    case 'note':
      return s(d.body ?? d.note ?? d.text);
    case 'marked_spam':
      return d.spam === false ? 'Marked as not spam' : 'Marked as spam';
    case 'step_started':
      return `Step started: ${s(d.name ?? d.step)}`;
    case 'step_done':
      return `Step done: ${s(d.name ?? d.step)}`;
    case 'step_skipped':
      return `Step skipped: ${s(d.name ?? d.step)}`;
    case 'step_failed':
      return `Step failed: ${s(d.name ?? d.step)}${d.error ? ` (${s(d.error)})` : ''}`;
    case 'review_requested':
      return `Review requested${d.reviewers ? ` from ${Array.isArray(d.reviewers) ? d.reviewers.join(', ') : s(d.reviewers)}` : ''}`;
    case 'approved':
      return `Approved${d.comment ? `: “${s(d.comment)}”` : ''}`;
    case 'rejected':
      return `Rejected${d.comment ? `: “${s(d.comment)}”` : ''}`;
    default:
      return human(e.type).replace(/^\w/, (c) => c.toUpperCase());
  }
}

export type EventTone = 'default' | 'success' | 'danger' | 'note' | 'system';

export function eventTone(type: string): EventTone {
  if (['approved', 'step_done', 'email_sent', 'webhook_sent', 'decided', 'resubmitted'].includes(type)) return 'success';
  if (['rejected', 'email_failed', 'step_failed', 'marked_spam', 'hook_failed', 'review_held', 'changes_not_sent'].includes(type)) return 'danger';
  if (type === 'note') return 'note';
  if (type.startsWith('step_') || type === 'routed' || type === 'created') return 'system';
  return 'default';
}
