'use client';

/**
 * One entry: answers (rendered with the field labels of the version it
 * answered), workflow fields, review decisions, timeline and notes, plus star,
 * read, print, resend notifications and spam actions.
 */
import { safeMailtoHref } from '@/lib/forms/safe-mailto';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Loader2, Mail, MailOpen, MessageSquarePlus, Printer, RefreshCw, ShieldAlert, ShieldCheck, Star } from 'lucide-react';
import { displayValue, renderTemplate, type Field, type FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { formsApi } from '@/lib/forms/api';
import { describeEvent, eventTone } from '@/lib/forms/events';
import { DEFAULT_DISPOSITIONS, DEFAULT_STATUSES, type Submission, type SubmissionEvent, type SubmissionPatch } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { FieldRow, ListInput, NativeSelect, StatusBadge, Textarea, formatDate, humanize, relativeTime } from '../ui';
import { applyPatch, summarize } from './inbox';
import { cn } from '@/lib/utils';
import { ReviewPanel } from './review-panel';
import type { ReviewInfo } from '@/lib/forms/review';

const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** The definition an entry answered: its version's, or the draft as a fallback. */
export function useEntryDefinition(formId: string, draft: FormDefinition, version: number | null | undefined) {
  const [def, setDef] = useState<FormDefinition>(draft);
  useEffect(() => {
    if (!version) return;
    formsApi
      .versions(formId)
      .then((vs) => {
        const v = vs.find((x) => x.version === version);
        if (v?.definition?.fields) setDef(v.definition);
      })
      .catch(() => undefined);
  }, [formId, version]);
  return def;
}

const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const fileSize = (bytes: unknown) => (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0 ? null : bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

/**
 * A file answer (spec 082): named, and downloaded through the API when `download` says which response it is.
 * The storage address an answer holds is never shown and never made a link. An expired or missing file says so.
 */
function FileAnswer({ field, value, download }: { field: Field; value: unknown; download?: { formId: string; submissionId: string } | undefined }) {
  const file = value && typeof value === 'object' && !Array.isArray(value) ? (value as { id?: unknown; name?: unknown; size?: unknown; expired?: unknown; missing?: unknown }) : null;
  const name = typeof file?.name === 'string' && file.name ? file.name : 'file';
  if (!file) return <span className="text-muted-foreground">A file answer that cannot be shown</span>;
  const size = fileSize(file.size);
  const mark = file.expired === true ? 'Expired' : file.missing === true ? 'Missing' : null;
  if (mark) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span>{name}</span>
        <span className="rounded border border-amber-600/50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">{mark}</span>
        <span className="text-xs text-muted-foreground">{mark === 'Expired' ? 'The file was removed when it expired.' : 'The file is no longer in storage.'}</span>
      </span>
    );
  }
  const linkable = download && FIELD_KEY.test(field.key) && typeof file.id === 'string' && /^[0-9a-f-]{36}$/.test(file.id);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span>{name}</span>
      {size && <span className="text-xs text-muted-foreground">{size}</span>}
      {linkable && (
        <a
          href={formsApi.fileUrl(download.formId, download.submissionId, field.key)}
          download
          aria-label={`Download ${name}`}
          className="inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-sm font-medium text-primary hover:bg-accent print:hidden"
        >
          <Download className="h-4 w-4" /> Download
        </a>
      )}
    </span>
  );
}

export function AnswerValue({ field, value, download }: { field: Field | undefined; value: unknown; download?: { formId: string; submissionId: string } | undefined }) {
  if (value === undefined || value === null || value === '') return <span className="text-muted-foreground">—</span>;
  if (field?.type === 'file') return <FileAnswer field={field} value={value} download={download} />;
  if (field?.type === 'url' && typeof value === 'string' && /^https?:\/\//.test(value)) {
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline-offset-4 hover:underline">
        {value}
      </a>
    );
  }
  if (field?.type === 'email' && typeof value === 'string') {
    const mailto = safeMailtoHref(value);
    if (!mailto) return <span className="break-all">{value}</span>;
    return (
      <a href={mailto} className="text-primary underline-offset-4 hover:underline">
        {value}
      </a>
    );
  }
  if (field?.type === 'rating') return <span>{'★'.repeat(Number(value) || 0)}<span className="text-muted-foreground">{'★'.repeat(Math.max(0, (field.max ?? 5) - (Number(value) || 0)))}</span> <span className="text-xs text-muted-foreground">({String(value)})</span></span>;
  return <span className="whitespace-pre-wrap break-words">{displayValue(field, value)}</span>;
}

export function SubmissionDetail({ sid }: { sid: string }) {
  const { form } = useFormWorkspace();
  const [s, setS] = useState<Submission | null>(null);
  const [events, setEvents] = useState<SubmissionEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const def = useEntryDefinition(form.id, form.definition, s?.version);
  const statuses = form.settings.workflow?.statuses ?? DEFAULT_STATUSES;
  const dispositions = form.settings.workflow?.dispositions ?? DEFAULT_DISPOSITIONS;
  const pipelineSteps = form.settings.pipeline?.steps ?? [];

  const loadEvents = useCallback(() => {
    formsApi
      .events(sid)
      .then(setEvents)
      .catch(() => setEvents([]));
  }, [sid]);

  const [reviewInfo, setReviewInfo] = useState<ReviewInfo | null>(null);
  const loadReview = useCallback(() => {
    formsApi
      .reviewInfo(sid)
      .then(setReviewInfo)
      .catch(() => setReviewInfo(null));
  }, [sid]);

  useEffect(() => {
    loadReview();
    formsApi
      .submission(sid)
      .then((x) => {
        setS(x);
        if (!x.read) {
          setS({ ...x, read: true });
          formsApi.updateSubmission(sid, { read: true }).catch(() => undefined);
        }
      })
      .catch((e) => setError((e as Error).message));
    loadEvents();
  }, [sid, loadEvents, loadReview]);

  const patch = async (p: SubmissionPatch, message?: string) => {
    if (!s) return;
    const before = s;
    setS(applyPatch(s, p));
    try {
      const saved = await formsApi.updateSubmission(s.id, p);
      if (saved) setS(saved);
      if (message) toast.success(message);
      loadEvents();
    } catch (e) {
      setS(before);
      toast.error('Could not update the entry', { description: (e as Error).message });
    }
  };

  const reviewStep = useMemo(() => {
    const current = s?.pipeline?.current;
    const step = pipelineSteps.find((x) => x.id === current);
    const waiting = s?.pipeline?.status ? /review|paused|waiting/.test(s.pipeline.status) : s?.status === 'in_review';
    return step?.type === 'review' && waiting ? step : null;
  }, [s, pipelineSteps]);

  async function resend() {
    if (!s) return;
    const notify = pipelineSteps.find((x) => x.type === 'notify');
    if (!window.confirm('Send this entry’s notifications again?')) return;
    setBusy('resend');
    try {
      await formsApi.rerun(s.id, notify?.id);
      toast.success('Notifications queued');
      loadEvents();
    } catch (e) {
      toast.error('Could not resend', { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function addNote() {
    if (!s || !note.trim()) return;
    const body = note.trim();
    setBusy('note');
    const optimistic: SubmissionEvent = { id: `tmp-${Date.now()}`, type: 'note', actor: 'You', data: { body }, createdAt: new Date().toISOString() };
    setEvents((e) => [...(e ?? []), optimistic]);
    setNote('');
    try {
      await formsApi.addNote(s.id, body);
      loadEvents();
    } catch (e) {
      setEvents((ev) => (ev ?? []).filter((x) => x.id !== optimistic.id));
      setNote(body);
      toast.error('Could not add the note', { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (error) {
    return (
      <div className="p-6">
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button asChild variant="outline" className="mt-3">
          <Link href={`/content/forms/${form.id}/entries`}>Back to entries</Link>
        </Button>
      </div>
    );
  }

  if (!s) {
    return (
      <div className="grid gap-4 p-6 lg:grid-cols-[1fr_320px]" aria-busy="true" aria-label="Loading entry">
        <Skeleton className="h-96" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const { title } = summarize(def, s);
  const shownFields = def.fields.filter((f) => !['statement', 'heading', 'section', 'hidden'].includes(f.type));
  const extra = Object.keys(s.answers).filter((k) => !def.fields.some((f) => f.key === k));
  const hiddenEntries = Object.entries(s.hidden);
  const metaEntries = Object.entries(s.meta).filter(([, v]) => v !== null && v !== undefined && v !== '');

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" className="h-11 w-11">
          <Link href={`/content/forms/${form.id}/entries`} aria-label="Back to entries">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">
            Received {formatDate(s.createdAt)} ({relativeTime(s.createdAt)}){s.version ? ` · version ${s.version}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-pressed={s.starred} aria-label={s.starred ? 'Unstar' : 'Star'} onClick={() => void patch({ starred: !s.starred })}>
            <Star className={cn('h-4 w-4', s.starred && 'fill-brand-saffron text-brand-saffron')} />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="Mark as unread" title="Mark as unread" onClick={() => void patch({ read: false }, 'Marked as unread')}>
            {s.read ? <Mail className="h-4 w-4" /> : <MailOpen className="h-4 w-4" />}
          </Button>
          <Button asChild variant="ghost" size="icon" className="h-11 w-11">
            <Link href={`/content/forms/${form.id}/entries/${s.id}/print`} aria-label="Print view" title="Print view">
              <Printer className="h-4 w-4" />
            </Link>
          </Button>
          <Button type="button" variant="outline" className="h-11" onClick={() => void resend()} disabled={busy === 'resend'}>
            {busy === 'resend' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Resend notifications
          </Button>
          {s.spam ? (
            <Button type="button" variant="outline" className="h-11" onClick={() => void patch({ spam: false }, 'Marked as not spam')}>
              <ShieldCheck className="mr-1.5 h-4 w-4" /> Not spam
            </Button>
          ) : (
            <Button type="button" variant="outline" className="h-11 text-destructive hover:text-destructive" onClick={() => void patch({ spam: true }, 'Marked as spam')}>
              <ShieldAlert className="mr-1.5 h-4 w-4" /> Spam
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {/* Spec 068: what the response offers now comes from the API, which also decides who may choose */}
          <ReviewPanel
            sid={sid}
            review={reviewInfo}
            instructions={typeof reviewStep?.config.instructions === 'string' ? reviewStep.config.instructions : undefined}
            onChanged={() => {
              void formsApi.submission(sid).then(setS).catch(() => undefined);
              loadReview();
              loadEvents();
            }}
          />

          <section aria-labelledby="answers-title" className="rounded-lg border bg-card">
            <h3 id="answers-title" className="border-b px-4 py-3 font-semibold">
              Answers
            </h3>
            <dl className="divide-y">
              {shownFields.map((f) => (
                <div key={f.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-4">
                  <dt className="text-sm text-muted-foreground">
                    {f.label || f.key}
                    {f.admin_only && <span className="ml-1 rounded bg-secondary px-1 text-[10px] uppercase">internal</span>}
                  </dt>
                  <dd className="text-sm">
                    <AnswerValue field={f} value={s.answers[f.key]} download={{ formId: form.id, submissionId: s.id }} />
                  </dd>
                </div>
              ))}
              {extra.map((k) => (
                <div key={k} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-4">
                  <dt className="font-mono text-sm text-muted-foreground">{k}</dt>
                  <dd className="text-sm">
                    <AnswerValue field={undefined} value={s.answers[k]} />
                  </dd>
                </div>
              ))}
            </dl>
            {(s.score !== null || s.ending || hiddenEntries.length > 0 || metaEntries.length > 0) && (
              <div className="grid gap-4 border-t bg-muted/30 px-4 py-3 text-sm sm:grid-cols-2">
                {s.score !== null && (
                  <p>
                    <span className="text-muted-foreground">Score:</span> <span className="font-semibold tabular-nums">{s.score}</span>
                  </p>
                )}
                {s.ending && (
                  <p>
                    <span className="text-muted-foreground">Ending shown:</span>{' '}
                    {(() => {
                      const ending = def.endings?.find((e) => e.id === s.ending);
                      // Fill merge tags the way the respondent saw them
                      return ending?.title
                        ? renderTemplate(ending.title, def, { answers: s.answers, hidden: s.hidden ?? {}, score: s.score ?? 0, formName: form?.name ?? '' })
                        : s.ending;
                    })()}
                  </p>
                )}
                {[...hiddenEntries, ...metaEntries].length > 0 && (
                  <dl className="space-y-0.5 sm:col-span-2">
                    {[...hiddenEntries, ...metaEntries].map(([k, v]) => (
                      <div key={k} className="flex gap-2">
                        <dt className="font-mono text-xs text-muted-foreground">{k}</dt>
                        <dd className="min-w-0 break-all text-xs">{String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}
          </section>

          <section aria-labelledby="timeline-title" className="rounded-lg border bg-card">
            <h3 id="timeline-title" className="border-b px-4 py-3 font-semibold">
              Timeline and notes
            </h3>
            <form
              className="space-y-2 border-b p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void addNote();
              }}
            >
              <label htmlFor="note" className="sr-only">
                Add a note
              </label>
              <Textarea
                id="note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a note. Mention @someone@example.com to email them."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void addNote();
                  }
                }}
              />
              <div className="flex justify-end">
                <Button type="submit" className="h-10" disabled={!note.trim() || busy === 'note'}>
                  <MessageSquarePlus className="mr-1.5 h-4 w-4" /> Add note
                </Button>
              </div>
            </form>
            {events === null ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6" />
                <Skeleton className="h-6" />
              </div>
            ) : (
              <ol className="space-y-0 p-4" aria-label="Timeline">
                {[...events].reverse().map((e) => {
                  const tone = eventTone(e.type);
                  return (
                    <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                      <span
                        aria-hidden
                        className={cn(
                          'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full',
                          tone === 'success' && 'bg-green-500',
                          tone === 'danger' && 'bg-destructive',
                          tone === 'note' && 'bg-brand-saffron',
                          tone === 'system' && 'bg-muted-foreground/40',
                          tone === 'default' && 'bg-primary'
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-sm', tone === 'note' && 'whitespace-pre-wrap rounded-md bg-muted px-3 py-2')}>{describeEvent(e)}</p>
                        <p className="text-xs text-muted-foreground">
                          {e.actor ?? 'System'} · <time dateTime={e.createdAt}>{formatDate(e.createdAt)}</time>
                        </p>
                      </div>
                    </li>
                  );
                })}
                {events.length === 0 && <li className="text-sm text-muted-foreground">No activity yet.</li>}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-4" aria-label="Workflow">
          <section className="space-y-4 rounded-lg border bg-card p-4">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 font-semibold">Workflow</h3>
              <StatusBadge status={s.status} />
              {s.spam && <StatusBadge status="spam" />}
            </div>
            <FieldRow id="entry-status" label="Status">
              <NativeSelect value={s.status} onChange={(e) => void patch({ status: e.target.value })}>
                {[...new Set([...statuses, s.status])].map((x) => (
                  <option key={x} value={x}>
                    {humanize(x)}
                  </option>
                ))}
              </NativeSelect>
            </FieldRow>
            <FieldRow id="entry-disposition" label="Disposition">
              <NativeSelect value={s.disposition ?? ''} onChange={(e) => void patch({ disposition: e.target.value || null })}>
                <option value="">None</option>
                {[...new Set([...dispositions, ...(s.disposition ? [s.disposition] : [])])].map((x) => (
                  <option key={x} value={x}>
                    {humanize(x)}
                  </option>
                ))}
              </NativeSelect>
            </FieldRow>
            <AssigneeInput value={s.assignee} onSave={(v) => void patch({ assignee: v }, v ? `Assigned to ${v}` : 'Unassigned')} />
            <FieldRow id="entry-tags" label="Tags">
              <ListInput id="entry-tags" label="Tags" value={s.tags} onChange={(tags) => void patch({ tags })} />
            </FieldRow>
            <FieldRow id="entry-due" label="Due" help={s.dueAt && new Date(s.dueAt) < new Date() ? 'Overdue' : undefined}>
              <Input type="datetime-local" value={toLocal(s.dueAt)} onChange={(e) => void patch({ due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} />
            </FieldRow>
          </section>
          {s.pipeline && (
            <section className="space-y-2 rounded-lg border bg-card p-4 text-sm">
              <h3 className="font-semibold">Pipeline</h3>
              <p className="text-muted-foreground">
                {humanize(s.pipeline.status ?? 'unknown')}
                {s.pipeline.current ? ` · at ${pipelineSteps.find((x) => x.id === s.pipeline!.current)?.name ?? s.pipeline.current}` : ''}
              </p>
              {pipelineSteps.length > 0 && <RerunControl steps={pipelineSteps.map((x) => ({ id: x.id, name: x.name || x.id }))} onRerun={async (from) => {
                try {
                  await formsApi.rerun(s.id, from);
                  toast.success('Pipeline restarted');
                  loadEvents();
                } catch (e) {
                  toast.error('Could not rerun', { description: (e as Error).message });
                }
              }} />}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function AssigneeInput({ value, onSave }: { value: string | null; onSave: (v: string | null) => void }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  const commit = () => {
    const next = v.trim() || null;
    if (next !== (value ?? null)) onSave(next);
  };
  return (
    <FieldRow id="entry-assignee" label="Assignee">
      <Input type="email" inputMode="email" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} placeholder="Unassigned" />
    </FieldRow>
  );
}

function RerunControl({ steps, onRerun }: { steps: Array<{ id: string; name: string }>; onRerun: (from: string) => Promise<void> }) {
  const [from, setFrom] = useState(steps[0]!.id);
  return (
    <div className="flex gap-2">
      <NativeSelect aria-label="Run again from step" className="h-10" value={from} onChange={(e) => setFrom(e.target.value)}>
        {steps.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </NativeSelect>
      <Button
        type="button"
        variant="outline"
        className="h-10 shrink-0"
        onClick={() => {
          if (window.confirm('Run the pipeline again from this step? Emails and webhooks in later steps are sent again.')) void onRerun(from);
        }}
      >
        Rerun
      </Button>
    </div>
  );
}
