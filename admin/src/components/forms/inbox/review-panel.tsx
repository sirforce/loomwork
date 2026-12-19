'use client';

/**
 * Deciding a review on a response (spec 068). The outcomes come from the API (`review` on the submission), which
 * also decides who may choose them: this panel offers, the server refuses.
 *
 * A person who arrives through an email action link sees the outcome they clicked, preselected, and a
 * confirmation. Opening the link decided nothing; only the button here does.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Loader2, MailQuestion, Undo2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { signOut } from '@/lib/auth-client';
import { getDisplayedEnvironment } from '@/lib/proxy-fetch';
import { formsApi, FormsApiError } from '@/lib/forms/api';
import { commentProblem, linkMessage, linkParams, modeText, outcomeLabel, withoutLinkParams, type LinkCheck, type ReviewInfo, type ReviewOutcome } from '@/lib/forms/review';
import { FieldRow, Textarea } from '../ui';

interface Props {
  sid: string;
  review: ReviewInfo | null;
  instructions?: string | undefined;
  /** Called after a decision, or when the response turned out to have moved on */
  onChanged: () => void;
}

const when = (iso: string) => new Date(iso).toLocaleString();

export function ReviewPanel({ sid, review, instructions, onChanged }: Props) {
  const router = useRouter();
  const [chosen, setChosen] = useState<ReviewOutcome | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** An email action link the person opened: its token, and what the API said about it */
  const [link, setLink] = useState<{ token: string; check: LinkCheck; returnTo: string } | null>(null);

  useEffect(() => {
    const params = linkParams(window.location.search);
    if (!params) return;
    // Where to come back to after switching account: the link as it was emailed, through /open/, so that the
    // other account's access is checked and this environment selected for it
    const environment = getDisplayedEnvironment();
    const returnTo = `${environment ? `/open/${encodeURIComponent(environment)}` : ''}${window.location.pathname}${window.location.search}`;
    // The token has been read: take it out of the address bar (and the history entry)
    window.history.replaceState(window.history.state, '', withoutLinkParams(window.location.pathname, window.location.search));
    let alive = true;
    formsApi
      .checkReviewLink(sid, params.decide, params.token)
      .then((check) => {
        if (!alive) return;
        setLink({ token: params.token, check, returnTo });
        if (check.state === 'ok') setChosen(check.outcome);
      })
      .catch((e) => {
        // Refused before the API was asked (for example the Viewer role): the link cannot be used by this person
        if (alive) setLink({ token: params.token, check: { state: 'cannot_decide', reason: e instanceof FormsApiError && e.status === 403 ? 'You are signed in, but your role here cannot decide a review. Nothing was decided.' : 'This link could not be checked. Nothing was decided.' }, returnTo });
      });
    return () => {
      alive = false;
    };
  }, [sid]);

  async function decide() {
    if (!chosen) return;
    const missing = commentProblem(chosen, comment);
    if (missing) {
      setProblem(missing);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // The link's token goes along only for the outcome the link was for
      const token = link?.check.state === 'ok' && link.check.outcome.id === chosen.id ? link.token : undefined;
      await formsApi.review(sid, chosen.id, chosen.comment === 'none' ? '' : comment, token);
      toast.success(`${chosen.label}: recorded`);
      setChosen(null);
      setComment('');
      setLink(null);
      onChanged();
    } catch (e) {
      const message = (e as Error).message;
      setProblem(message);
      // Someone else got there first, or the review moved on: show the response as it is now
      if (e instanceof FormsApiError && e.status === 409) onChanged();
    } finally {
      setBusy(false);
    }
  }

  const notice = link ? linkMessage(link.check) : null;
  const linkNotice = notice && (
    <div role="status" className="mb-3 flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
      <MailQuestion className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="space-y-2">
        <p>{notice}</p>
        {link?.check.state === 'wrong_person' && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => void signOut().then(() => router.push(`/login?callbackUrl=${encodeURIComponent(link.returnTo)}`))}
          >
            Switch account
          </Button>
        )}
      </div>
    </div>
  );

  if (!review) return linkNotice ? <section aria-label="Review link" className="rounded-lg border p-4">{linkNotice}</section> : null;

  if (review.waiting === 'changes') {
    return (
      <section aria-labelledby="review-title" className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-4">
        {linkNotice}
        <h3 id="review-title" className="flex items-center gap-2 font-semibold">
          <Undo2 className="h-4 w-4" aria-hidden /> Sent back to the respondent
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {review.requested_by} asked for changes on {when(review.requested_at)} (round {review.round}). The review continues when the respondent sends the form again.
        </p>
        <p className="mt-2 whitespace-pre-wrap rounded-md border bg-background p-3 text-sm">{review.comment}</p>
      </section>
    );
  }

  const fromLink = link?.check.state === 'ok' && chosen?.id === link.check.outcome.id;
  return (
    <section aria-labelledby="review-title" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
      {linkNotice}
      <h3 id="review-title" className="font-semibold">
        Waiting for review: {review.name || review.step}
      </h3>
      {instructions && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{instructions}</p>}
      <p className="mt-1 text-sm text-muted-foreground">{modeText(review.mode, review.reviewers.length)}</p>

      {review.held && (
        <p role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>This review is held: {review.held}. A reviewer must be a member with the Editor role or above. The environment&apos;s Admins have been told.</span>
        </p>
      )}

      {review.reviewers.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm" aria-label="Reviewers">
          {review.reviewers.map((reviewer) => {
            const decision = review.decisions.find((d) => d.by.toLowerCase() === reviewer.toLowerCase());
            return (
              <li key={reviewer} className="flex flex-wrap items-center gap-2">
                {decision ? decision.outcome === 'reject' ? <XCircle className="h-4 w-4 text-destructive" aria-hidden /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> : <span className="inline-block h-4 w-4 rounded-full border" aria-hidden />}
                <span className="font-medium">{reviewer}</span>
                <span className="text-muted-foreground">{decision ? `${outcomeLabel(review.outcomes, decision.outcome)} · ${when(decision.at)}` : 'has not decided'}</span>
                {decision?.comment && <span className="w-full pl-6 text-muted-foreground">“{decision.comment}”</span>}
              </li>
            );
          })}
        </ul>
      )}

      {review.changes?.unavailable && <p className="mt-3 text-sm text-muted-foreground">This response cannot be sent back: {review.changes.unavailable}.</p>}
      {review.changes?.at_limit && <p className="mt-3 text-sm text-muted-foreground">This response has been sent back {review.changes.max_rounds} times, the limit for this step. Asking again takes it to the path set for that.</p>}

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Outcomes">
        {review.outcomes.map((o) => (
          <Button
            key={o.id}
            type="button"
            aria-pressed={chosen?.id === o.id}
            variant={chosen?.id === o.id ? 'default' : 'outline'}
            className={`h-11 ${o.style === 'danger' && chosen?.id !== o.id ? 'text-destructive hover:text-destructive' : ''}`}
            onClick={() => {
              setChosen(o);
              setProblem(null);
            }}
            disabled={busy}
          >
            {o.label}
          </Button>
        ))}
      </div>

      {chosen && (
        <div className="mt-3 space-y-3 rounded-md border bg-background p-3">
          <p className="text-sm font-medium">
            {fromLink ? `You opened a link to choose “${chosen.label}”. Nothing is decided until you confirm.` : `Confirm “${chosen.label}”?`}
          </p>
          {chosen.comment !== 'none' && (
            <FieldRow id="review-comment" label={chosen.id === 'request_changes' ? 'What needs to change (sent to the respondent)' : `Comment${chosen.comment === 'required' ? '' : ' (optional)'}`}>
              <Textarea id="review-comment" rows={3} maxLength={5000} value={comment} onChange={(e: { target: { value: string } }) => setComment(e.target.value)} />
            </FieldRow>
          )}
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <div className="flex gap-2">
            <Button type="button" className="h-11" onClick={() => void decide()} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Confirm: {chosen.label}
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => { setChosen(null); setProblem(null); }} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {!chosen && problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}
    </section>
  );
}
