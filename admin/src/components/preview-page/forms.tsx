'use client';

/**
 * The forms of the public preview page (spec 083, step 3): the password, the emailed code, and the response.
 * Each posts JSON to its own address under the page (same origin; the server holds what was shown in an
 * HttpOnly cookie). Nothing is kept in the browser's storage, and nothing typed here goes into an address.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  codeWords, COMMENT_MAX, emailWords, feedbackWords, NAME_MAX, NO_MAIL_WORDS, passwordWords, READERS, SENT_WORDS, signedWords, VERDICTS, waitUntil, waitWords,
  type FormProblem, type Reviewer,
} from '@/lib/preview-page/words';

interface Reply {
  ok: boolean;
  problem?: FormProblem;
  retry_after?: number | null;
  next?: 'code';
  changed?: boolean;
}

async function post(action: string, body: unknown): Promise<Reply> {
  try {
    const res = await fetch(action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer' });
    const reply = (await res.json().catch(() => null)) as Reply | null;
    if (reply && typeof reply.ok === 'boolean') return reply;
    return { ok: false, problem: res.status === 429 ? 'limited' : 'unavailable' };
  } catch {
    return { ok: false, problem: 'unavailable' };
  }
}

/** Always in the page, so that what appears in it is read out */
function Status({ id, children, tone = 'plain' }: { id?: string; children: ReactNode; tone?: 'plain' | 'problem' }) {
  return (
    <p id={id} role="status" aria-live="polite" data-tone={tone} className={`min-h-5 text-sm ${tone === 'problem' ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
      {children ? (
        <>
          {tone === 'problem' && <span aria-hidden="true">⚠ </span>}
          {children}
        </>
      ) : null}
    </p>
  );
}

export function PasswordForm({ action }: { action: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // The page is this one question: the keyboard starts in its field
  useEffect(() => {
    input.current?.focus();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setProblem(passwordWords('empty'));
      input.current?.focus();
      return;
    }
    setBusy(true);
    setProblem('');
    const reply = await post(`${action}/unlock`, { password });
    if (reply.ok) {
      window.location.reload();
      return;
    }
    setBusy(false);
    setProblem(passwordWords(reply.problem ?? 'unavailable', reply.retry_after ?? null, waitUntil(reply.retry_after ?? null)));
    input.current?.focus();
    input.current?.select();
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-password`}>Password</Label>
        <div className="flex gap-2">
          <Input
            ref={input} id={`${id}-password`} name="password" type={show ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setProblem(''); }}
            autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={200} required aria-invalid={problem ? true : undefined} aria-describedby={`${id}-status`} className="min-h-11"
          />
          <Button type="button" variant="outline" className="min-h-11 shrink-0" aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((s) => !s)}>{show ? 'Hide' : 'Show'}</Button>
        </div>
      </div>
      <Status id={`${id}-status`} tone="problem">{problem}</Status>
      <Button type="submit" disabled={busy} className="min-h-11 w-full sm:w-auto">{busy ? 'Checking…' : 'Open the preview'}</Button>
    </form>
  );
}

export function EmailCodeForm({ action }: { action: string }) {
  const id = useId();
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: 'email' | 'code'; text: string } | null>(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    emailInput.current?.focus();
  }, []);
  // The code field is where the person goes on once it is there
  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  const address = () => {
    const typed = email.trim();
    if (/^\S+@\S+\.\S+$/.test(typed)) return typed;
    setProblem({ field: 'email', text: emailWords('empty') });
    emailInput.current?.focus();
    return null;
  };

  async function ask(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    const to = address();
    if (!to) return;
    setBusy(true);
    setProblem(null);
    setNote('');
    const reply = await post(`${action}/code`, { email: to });
    setBusy(false);
    if (!reply.ok) {
      setProblem({ field: 'email', text: emailWords(reply.problem ?? 'unavailable', reply.retry_after ?? null, waitUntil(reply.retry_after ?? null)) });
      return;
    }
    setNote(SENT_WORDS);
    setStep('code');
  }

  /** Someone who asked for a code earlier (in another tab, on another device) goes straight to typing it */
  function have() {
    if (!address()) return;
    setProblem(null);
    setNote('');
    setStep('code');
  }

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Whatever came with a pasted code: spaces, a dash
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setProblem({ field: 'code', text: codeWords('empty') });
      codeInput.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const reply = await post(`${action}/verify`, { email: email.trim(), code: digits });
    if (reply.ok) {
      window.location.reload();
      return;
    }
    setBusy(false);
    setNote('');
    setProblem({ field: 'code', text: codeWords(reply.problem ?? 'unavailable', reply.retry_after ?? null, waitUntil(reply.retry_after ?? null)) });
    codeInput.current?.focus();
    codeInput.current?.select();
  }

  const status = <Status id={`${id}-status`} tone={problem ? 'problem' : 'plain'}>{problem?.text || note}</Status>;
  return (
    <div className="space-y-4">
      <form onSubmit={ask} noValidate className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor={`${id}-email`}>Your email address</Label>
          <Input
            ref={emailInput} id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required
            value={email} onChange={(e) => { setEmail(e.target.value); if (problem?.field === 'email') setProblem(null); }} readOnly={step === 'code'}
            aria-invalid={problem?.field === 'email' ? true : undefined} aria-describedby={`${id}-hint ${id}-status`}
            className={`min-h-11 ${step === 'code' ? 'cursor-default border-dashed bg-muted text-muted-foreground' : ''}`}
          />
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">Enter the email address the link was sent to. We email a six-digit code to it, to check that it is you.</p>
        </div>
        {/* Between the field and the button: what is wrong with the address is read where it is fixed */}
        {step === 'email' && status}
        {step === 'email' && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" disabled={busy} className="min-h-11">{busy ? 'Sending…' : 'Send me a code'}</Button>
            <Button type="button" variant="outline" disabled={busy} className="min-h-11" onClick={have}>I already have a code</Button>
          </div>
        )}
      </form>

      {step === 'code' && (
        <form onSubmit={check} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`${id}-code`}>Code from the email</Label>
            <Input
              ref={codeInput} id={`${id}-code`} name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={14} required
              value={code} onChange={(e) => { setCode(e.target.value); if (problem?.field === 'code') setProblem(null); }} aria-invalid={problem?.field === 'code' ? true : undefined} aria-describedby={`${id}-status`} className="min-h-11 max-w-48 text-lg tracking-widest"
            />
          </div>
          {status}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button type="submit" disabled={busy} className="min-h-11">{busy ? 'Checking…' : 'Open the preview'}</Button>
            <Button type="button" variant="outline" disabled={busy} className="min-h-11" onClick={() => void ask()}>Send a new code</Button>
            <Button type="button" variant="ghost" disabled={busy} className="min-h-11" onClick={() => { setStep('email'); setCode(''); setNote(''); setProblem(null); setTimeout(() => emailInput.current?.focus(), 0); }}>Use another address</Button>
          </div>
          <p className="text-sm text-muted-foreground">{NO_MAIL_WORDS}</p>
        </form>
      )}
    </div>
  );
}

export function FeedbackForm({ action, who, responded = false }: { action: string; who: Reviewer; responded?: boolean }) {
  const id = useId();
  const done = useRef<HTMLHeadingElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [verdict, setVerdict] = useState('');
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: 'verdict' | 'form'; text: string } | null>(null);
  const [sent, setSent] = useState('');
  const [again, setAgain] = useState(responded);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);
  // "Change my response" leads to the first answer
  useEffect(() => {
    if (changing && !sent) first.current?.focus();
  }, [changing, sent]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!verdict) {
      setProblem({ field: 'verdict', text: feedbackWords('choose') });
      first.current?.focus();
      return;
    }
    if (comment.trim().length > COMMENT_MAX) return setProblem({ field: 'form', text: feedbackWords('too-long') });
    setBusy(true);
    setProblem(null);
    const reply = await post(`${action}/feedback`, { feedback: verdict, comment: comment.trim(), ...(who === 'public' && name.trim() && { name: name.trim() }) });
    setBusy(false);
    if (!reply.ok) return setProblem({ field: 'form', text: feedbackWords(reply.problem ?? 'unavailable', reply.retry_after ?? null, waitUntil(reply.retry_after ?? null)) });
    const said = VERDICTS.find((v) => v.value === verdict)?.said ?? 'Your response was sent.';
    setSent(reply.changed || (again && who !== 'public') ? `Your response was changed. ${said}` : said);
    setAgain(true);
  }

  const left = COMMENT_MAX - comment.trim().length;
  return (
    <section aria-labelledby={`${id}-heading`} className="rounded-lg border bg-card p-4 sm:p-6">
      <h2 id={`${id}-heading`} ref={done} tabIndex={-1} className="font-display text-lg font-semibold outline-none">{sent ? 'Thank you' : 'Your response'}</h2>
      {/* Always in the page: what is said after sending is read out */}
      <p role="status" aria-live="polite" className={sent ? 'mt-2 text-sm' : 'sr-only'}>{sent ? `${sent} It goes to ${READERS}.` : ''}</p>
      {sent ? (
        <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={() => { setSent(''); setProblem(null); setChanging(true); }}>Change my response</Button>
      ) : (
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          {again && <p className="text-sm">You have responded from this browser. Sending again replaces that response.</p>}
          <fieldset className="space-y-2" aria-describedby={problem?.field === 'verdict' ? `${id}-verdict-error` : undefined}>
            <legend className="text-sm font-medium">What do you think? (choose one)</legend>
            <div className="flex flex-col gap-2 sm:flex-row">
              {VERDICTS.map((v, index) => (
                <label key={v.value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  <input
                    ref={index === 0 ? first : undefined} type="radio" name={`${id}-verdict`} value={v.value} checked={verdict === v.value} required
                    aria-invalid={problem?.field === 'verdict' ? true : undefined} onChange={() => { setVerdict(v.value); setProblem(null); }} className="h-4 w-4"
                  />
                  {v.label}
                </label>
              ))}
            </div>
            <p id={`${id}-verdict-error`} role="status" aria-live="polite" className="min-h-5 text-sm font-medium text-destructive">{problem?.field === 'verdict' && <><span aria-hidden="true">⚠ </span>{problem.text}</>}</p>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor={`${id}-comment`}>Comment (optional)</Label>
            <textarea
              id={`${id}-comment`} name="comment" rows={4} maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} aria-describedby={`${id}-left ${id}-signed`}
              className="flex min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
            <p id={`${id}-left`} className="text-xs text-muted-foreground">{left.toLocaleString('en')} characters left. Your comment goes to {READERS}.</p>
            <p id={`${id}-signed`} className="text-sm">{signedWords(who)}</p>
          </div>
          {who === 'public' && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-name`}>Your name (optional)</Label>
              <Input id={`${id}-name`} name="name" type="text" autoComplete="name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 sm:max-w-sm" />
            </div>
          )}
          <Status tone="problem">{problem?.field === 'form' ? problem.text : ''}</Status>
          <Button type="submit" disabled={busy} className="min-h-11 w-full sm:w-auto">{busy ? 'Sending…' : 'Send response'}</Button>
        </form>
      )}
    </section>
  );
}

const never = () => () => undefined;

/** A time in the reader's own zone, with the zone said; until the browser has it (and on the server), in UTC */
export function LocalTime({ iso }: { iso: string }) {
  const date = new Date(iso);
  const valid = !Number.isNaN(date.getTime());
  // The browser's zone is not known on the server: the same words there and at first, the reader's own after
  const local = useSyncExternalStore(
    never,
    () => (valid ? date.toLocaleString(undefined, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : null),
    () => null
  );
  const fallback = valid ? `${date.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' })} UTC` : iso;
  return <time dateTime={iso}>{local ?? fallback}</time>;
}

/** "Try again after 3:45 PM.", on the reader's own clock; until the browser has it, in minutes */
export function RetryAt({ seconds, since }: { seconds: number | null; since: number }) {
  const at = useSyncExternalStore(never, () => waitUntil(seconds, since) ?? null, () => null);
  return <>{waitWords(seconds, at ?? undefined)}</>;
}

/** For someone signed in with an account the preview is not for: out, and back here to sign in with another */
export function SignOutAndReturn({ action }: { action: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function out() {
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) throw new Error('refused');
      // (A route that sets a cookie and redirects, not a page of the app: a full navigation on purpose)
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${action}/sign-in`);
    } catch {
      setBusy(false);
      setProblem('Signing out did not work. Sign out in the Admin UI, then open the link again.');
    }
  }
  return (
    <div className="space-y-2">
      <Button type="button" disabled={busy} className="min-h-11" onClick={() => void out()}>{busy ? 'Signing out…' : 'Sign out and use another account'}</Button>
      <Status tone="problem">{problem}</Status>
    </div>
  );
}
