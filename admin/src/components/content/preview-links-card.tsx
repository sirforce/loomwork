'use client';

/**
 * The Preview links card of a content editor (spec 083, step 3): the item's links, who may open each, what it
 * shows, when it expires, who has opened it and what they answered; making one, copying its address, deleting it.
 *
 * The address of a link is its secret. The API gives it, and who the reviewers are, to Editors and above only,
 * so a Viewer's card shows the links without either; nothing here decides that. A link's password is typed (or
 * generated) once and never shown again.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Link2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { historyApi, problemWords, when, type Version } from '@/lib/content-history';
import {
  accessWords, byWords, checkNewLink, copyText, DATA_NOTE, expiryWords, EXPIRY_CHOICES, fromNameOf, generatePassword, handOutWords, isLive, madeWords, MAX_PEOPLE, MESSAGE_MAX, nameOf, newLinkBody,
  NO_ADDRESSES, NO_PREVIEW_LINKS, openedWords, parseEmails, peopleOf, previewApi, responsesWords, rowWords, showsWords, TITLE_MAX, verdictWords, viewerWords,
  type Access, type NewLink, type NewLinkErrors, type PreviewItem, type PreviewLink, type PreviewLinkDetail,
} from '@/lib/content-previews';
import { cn } from '@/lib/utils';

interface Props {
  item: PreviewItem;
  /** "page", "post", "item" */
  what: string;
  /** Editors and above. The proxy and the API decide; this keeps a button that cannot work out of sight */
  canMake: boolean;
  /** The demo visitor is refused every preview route: the card says so and asks nothing */
  isDemoVisitor?: boolean;
  /** Outside Development the sentence names the environment */
  environment: { name: string; type: string } | null;
  /** The signed-in person's display name: a reviewer is told the preview is from them */
  fromName?: string | null;
}

export const SHOWN_IN_CARD = 3;
export const DEMO_WORDS = 'Preview links are not available in the demo.';
const FIELD = 'min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm';
const CHOICE = 'flex min-h-11 cursor-pointer items-start gap-2 rounded-md border px-3 py-2.5 text-sm has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60';
/** What was done, said where it was done (as the Schedule card says it) */
const SAID = 'rounded-md border border-green-600/40 bg-green-600/10 p-2 text-sm';

/**
 * After a dialog closes, the keyboard goes back to the button that opened it, found by its name (a click does not
 * focus a button in every browser, so "what had focus" is not it); or, when that button is gone (a deleted row),
 * to the first of `fallback`.
 */
function useOpener(root: () => HTMLElement | null, fallback: string[]) {
  const opener = useRef<string | null>(null);
  return {
    remember: (action: string) => {
      opener.current = action;
    },
    back: (event?: Event) => {
      event?.preventDefault();
      const wanted = opener.current;
      opener.current = null;
      setTimeout(() => {
        const find = (action: string) => root()?.querySelector<HTMLElement>(`[data-action="${action}"]`);
        const to = (wanted && find(wanted)) || fallback.map(find).find(Boolean) || root()?.querySelector<HTMLElement>('[role="region"]');
        to?.focus();
      }, 0);
    },
  };
}

/** A moment in the reader's own time (the only zone this card shows, so it is not named) */
function Time({ iso }: { iso: string }) {
  return <time dateTime={iso}>{when(iso)}</time>;
}

// ---------------------------------------------------------------------------------------------------------------

interface RowProps {
  link: PreviewLink;
  canMake: boolean;
  busy: boolean;
  /** The link whose address was copied a moment ago: its button says so */
  copied: string | null;
  onCopy: (link: PreviewLink) => void;
  onViews: (link: PreviewLink) => void;
  onDelete: (link: PreviewLink) => void;
}

function LinkRow({ link, canMake, busy, copied, onCopy, onViews, onDelete }: RowProps) {
  const live = isLive(link);
  const name = nameOf(link);
  return (
    <li className="space-y-2 rounded-md border p-3" data-testid="preview-link" data-link={link.id}>
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">
          {name}
          {!live && <span className="ml-2 rounded border border-foreground/40 px-1.5 py-0.5 text-xs font-semibold">Expired</span>}
        </p>
        <p className="text-sm">{accessWords(link)} · {showsWords(link)}</p>
        <p className="text-xs text-muted-foreground">
          {expiryWords(link)}{link.expires_at && <> (<Time iso={link.expires_at} />)</>}
        </p>
        <p className="text-xs text-muted-foreground">
          {openedWords(link)}{link.last_viewed_at && <>, last on <Time iso={link.last_viewed_at} /></>} · {responsesWords(link)}
        </p>
        <p className="text-xs text-muted-foreground">Made by {byWords(link)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {link.preview_url && live && (
          <>
            <Button type="button" variant="outline" className="h-11" data-action={`copy-${link.id}`} aria-label={copied === link.id ? `Copied: ${name}` : `Copy link: ${name}`} onClick={() => onCopy(link)}>
              {copied === link.id ? <><Check className="mr-2 h-4 w-4" aria-hidden />Copied</> : <><Copy className="mr-2 h-4 w-4" aria-hidden />Copy link</>}
            </Button>
            <a
              href={link.preview_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`Open: ${name} (new tab)`}
              className="inline-flex h-11 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <ExternalLink className="mr-2 h-4 w-4" aria-hidden />Open
            </a>
          </>
        )}
        <Button type="button" variant="outline" className="h-11" data-action={`views-${link.id}`} aria-label={`Views and responses: ${name}`} onClick={() => onViews(link)}>Views and responses</Button>
        {canMake && (
          <Button type="button" variant="outline" className="h-11" data-action={`delete-${link.id}`} disabled={busy} aria-label={`Delete: ${name}`} onClick={() => onDelete(link)}>Delete</Button>
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------------------------------------------

/** The address of a link, selected, with Copy; and "Copied" said. Works without the clipboard: the text is there to copy. */
function Address({ url, autoFocus = false, note }: { url: string; autoFocus?: boolean; note: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!autoFocus) return;
    const soon = setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
    return () => clearTimeout(soon);
  }, [autoFocus]);
  async function copy() {
    const done = await copyText(url);
    input.current?.focus();
    input.current?.select();
    setSaid(done ? 'Copied.' : 'Your browser did not allow copying. The link is selected: copy it with Ctrl+C, or ⌘C on a Mac.');
  }
  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-url`} className="text-sm font-medium">Link</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input ref={input} id={`${id}-url`} readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${FIELD} font-mono text-xs`} aria-describedby={`${id}-said ${id}-note`} />
        <Button type="button" className="h-11 shrink-0" onClick={() => void copy()}><Copy className="mr-2 h-4 w-4" aria-hidden />Copy link</Button>
      </div>
      <p id={`${id}-said`} role="status" aria-live="polite" className="min-h-5 text-sm">
        {said && <><Check className="mr-1 inline h-4 w-4" aria-hidden />{said}</>}
      </p>
      <p id={`${id}-note`} className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------

interface NewProps {
  base: string;
  what: string;
  canEmail: boolean;
  opens: 'page' | 'data';
  teamLinks: boolean;
  environment: Props['environment'];
  fromName: string | undefined;
  onMade: (link: PreviewLink) => void;
  onClose: () => void;
  onCloseFocus: (event: Event) => void;
}

const EMPTY: NewLink = { access: 'public', password: '', people: '', days: 7, version: null, title: '', message: '' };

function NewLinkDialog({ base, what, canEmail, opens, teamLinks, environment, fromName, onMade, onClose, onCloseFocus }: NewProps) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [input, setInput] = useState<NewLink>(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [versionsProblem, setVersionsProblem] = useState('');
  const [errors, setErrors] = useState<NewLinkErrors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ link: PreviewLink; withPassword: boolean } | null>(null);
  const [opened] = useState(() => Date.now());
  /** What is typed into a field takes that field's error away */
  const set = (patch: Partial<NewLink>) => {
    setInput((v) => ({ ...v, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch)) delete next[key as keyof NewLinkErrors];
      return next;
    });
  };

  // The versions to choose from, as the History tab lists them (the newest twenty)
  useEffect(() => {
    let alive = true;
    historyApi
      .list(base.replace(/preview\/$/, 'versions/'))
      .then((page) => alive && setVersions(page.data))
      .catch(() => alive && (setVersions([]), setVersionsProblem('The versions could not be loaded. The link can still show the newest draft.')));
    return () => {
      alive = false;
    };
  }, [base]);

  const people = useMemo(() => parseEmails(input.people), [input.people]);
  const until = useMemo(() => new Date(opened + input.days * 86_400_000), [opened, input.days]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found = checkNewLink(input, { canEmail, opens, teamLinks });
    setErrors(found);
    setProblem('');
    const first = (['access', 'password', 'people', 'title', 'message'] as const).find((k) => found[k]);
    if (first) {
      form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const link = await previewApi.create(base, { ...newLinkBody(input), ...(fromName && { from_name: fromName }) });
      setMade({ link, withPassword: input.access !== 'login_required' && !!input.password });
      // The password is not kept anywhere on this screen once it has been sent
      setInput(EMPTY);
      onMade(link);
    } catch (e) {
      setProblem(problemWords(e, 'The link could not be made. Try again.', NO_PREVIEW_LINKS));
    } finally {
      setBusy(false);
    }
  }

  const fieldError = (name: keyof NewLinkErrors) => errors[name] && <p id={`${id}-${name}-error`} className="text-sm font-medium text-destructive"><AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />{errors[name]}</p>;
  const kinds: Array<{ value: Access; label: string; hint: string; off?: string }> = [
    { value: 'public', label: 'Anyone with the link', hint: 'No account needed. Add a password below to ask for one.' },
    { value: 'email_allowlist', label: 'People on a list', hint: 'You send them the link. Each person then proves their email address with a code we email them.', ...(!canEmail && { off: 'This environment cannot send email, so it cannot send those codes.' }) },
    { value: 'login_required', label: 'Team members', hint: 'People who can sign in to this environment. Their name is recorded when they open it.', ...(!teamLinks && { off: 'Needs the Admin UI\'s preview page, which this server is not set up to use.' }) },
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" onCloseAutoFocus={onCloseFocus}>
        {made ? (
          <>
            <DialogHeader>
              <DialogTitle>Preview link made</DialogTitle>
              <DialogDescription>{accessWords(made.link)} · {showsWords(made.link)} · {expiryWords(made.link).toLowerCase()}</DialogDescription>
            </DialogHeader>
            {/* Said once, when this takes the place of the form: the dialog's title is not read again */}
            <p role="status" aria-live="polite" className="sr-only">{made.link.preview_url ? 'Preview link made. The link is selected.' : 'Preview link made.'}</p>
            {made.link.preview_url ? <Address url={made.link.preview_url} autoFocus note={madeWords(made.link)} /> : <p className="text-sm">{NO_ADDRESSES}</p>}
            {made.withPassword && <p className="text-sm"><strong>The password is not shown again.</strong> Send it to the reviewer separately from the link. If it is lost, delete this link and make a new one.</p>}
            {made.link.opens === 'data' && <p className="text-sm">{DATA_NOTE}</p>}
            <DialogFooter>
              <Button type="button" className="h-11" onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form ref={form} onSubmit={submit} noValidate className="space-y-5">
            <DialogHeader>
              <DialogTitle>New preview link</DialogTitle>
              <DialogDescription>A link that shows this {what}&apos;s draft to a client, a reviewer or your team. Nothing on the site changes.</DialogDescription>
            </DialogHeader>

            <fieldset className="space-y-2" aria-describedby={errors.access ? `${id}-access-error` : undefined}>
              <legend className="text-sm font-medium">Who may open it</legend>
              {kinds.map((kind, index) => (
                <label key={kind.value} className={CHOICE}>
                  <input
                    type="radio" name={`${id}-access`} value={kind.value} className="mt-1 h-4 w-4" checked={input.access === kind.value} disabled={!!kind.off}
                    {...(index === 0 && { 'data-field': 'access' })} onChange={() => { set({ access: kind.value }); setErrors({}); }}
                  />
                  <span><span className="font-medium">{kind.label}</span><span className="block text-muted-foreground">{kind.off ? `Not available: ${kind.off}` : kind.hint}</span></span>
                </label>
              ))}
              {fieldError('access')}
            </fieldset>

            {input.access === 'email_allowlist' && (
              <div className="space-y-2">
                <label htmlFor={`${id}-people`} className="text-sm font-medium">People</label>
                <textarea
                  id={`${id}-people`} data-field="people" rows={3} value={input.people} onChange={(e) => set({ people: e.target.value })} autoCapitalize="none" spellCheck={false} inputMode="email"
                  aria-invalid={errors.people ? true : undefined} aria-describedby={`${id}-people-hint${errors.people ? ` ${id}-people-error` : ''}`} className={FIELD}
                />
                <p id={`${id}-people-hint`} className="text-xs text-muted-foreground">Email addresses, one per line or separated by commas. At most {MAX_PEOPLE}. {people.emails.length > 0 && `${people.emails.length} so far.`}</p>
                {fieldError('people')}
              </div>
            )}

            {input.access !== 'login_required' && (
              <div className="space-y-2">
                <label htmlFor={`${id}-password`} className="text-sm font-medium">Password (optional)</label>
                <div className="flex flex-wrap gap-2">
                  {/* Not a password of the person at the keyboard: nothing for a password manager to fill in or keep */}
                  <input
                    id={`${id}-password`} data-field="password" type={showPassword ? 'text' : 'password'} value={input.password} onChange={(e) => set({ password: e.target.value })} autoComplete="off" data-1p-ignore data-lpignore="true" autoCapitalize="none" spellCheck={false} maxLength={72}
                    aria-invalid={errors.password ? true : undefined} aria-describedby={`${id}-password-hint${errors.password ? ` ${id}-password-error` : ''}`} className={cn(FIELD, 'w-auto flex-1 basis-40')}
                  />
                  <Button type="button" variant="outline" className="h-11 shrink-0" aria-pressed={showPassword} aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((s) => !s)}>{showPassword ? 'Hide' : 'Show'}</Button>
                  <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => { set({ password: generatePassword() }); setShowPassword(true); }}>Generate</Button>
                </div>
                <p id={`${id}-password-hint`} className="text-xs text-muted-foreground">At least 8 characters. It is not shown again after the link is made: note it now, and send it separately from the link.</p>
                {fieldError('password')}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor={`${id}-days`} className="text-sm font-medium">Expires in</label>
              <select id={`${id}-days`} value={input.days} onChange={(e) => set({ days: Number(e.target.value) })} className={FIELD}>
                {EXPIRY_CHOICES.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
              </select>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">What it shows</legend>
              <label className={CHOICE}>
                <input type="radio" name={`${id}-shows`} className="mt-1 h-4 w-4" checked={!pin} onChange={() => { setPin(false); set({ version: null }); }} />
                <span><span className="font-medium">The newest draft</span><span className="block text-muted-foreground">Whatever it is when the link is opened: later changes show too.</span></span>
              </label>
              <label className={CHOICE}>
                <input
                  type="radio" name={`${id}-shows`} className="mt-1 h-4 w-4" checked={pin} disabled={!versions?.length}
                  onChange={() => { setPin(true); const v = versions?.[0]; if (v) set({ version: { number: v.version_number, locale: v.locale } }); }}
                />
                <span><span className="font-medium">One version</span><span className="block text-muted-foreground">{versions === null ? 'Loading the versions…' : versions.length ? 'It stays as it is, whatever is saved later.' : versionsProblem || 'This item has no versions yet.'}</span></span>
              </label>
              {pin && versions && versions.length > 0 && (
                <div className="space-y-1 pl-6">
                  <label htmlFor={`${id}-version`} className="text-sm font-medium">Version</label>
                  <select
                    id={`${id}-version`} className={FIELD} value={input.version?.number ?? ''} aria-describedby={`${id}-version-hint`}
                    onChange={(e) => { const v = versions.find((x) => x.version_number === Number(e.target.value)); if (v) set({ version: { number: v.version_number, locale: v.locale } }); }}
                  >
                    {versions.map((v) => <option key={v.version_number} value={v.version_number}>Version {v.version_number}, saved {when(v.created_at)}{v.live ? ' (on the site now)' : ''}</option>)}
                  </select>
                  <p id={`${id}-version-hint`} className="text-xs text-muted-foreground">The newest twenty versions can be chosen here.</p>
                </div>
              )}
            </fieldset>

            <div className="space-y-2">
              <label htmlFor={`${id}-title`} className="text-sm font-medium">Title for the reviewer (optional)</label>
              <input id={`${id}-title`} data-field="title" type="text" value={input.title} onChange={(e) => set({ title: e.target.value })} maxLength={TITLE_MAX} aria-invalid={errors.title ? true : undefined} aria-describedby={errors.title ? `${id}-title-error` : undefined} className={FIELD} />
              {fieldError('title')}
            </div>
            <div className="space-y-2">
              <label htmlFor={`${id}-message`} className="text-sm font-medium">Message for the reviewer (optional)</label>
              <textarea id={`${id}-message`} data-field="message" rows={3} value={input.message} onChange={(e) => set({ message: e.target.value })} maxLength={MESSAGE_MAX} aria-invalid={errors.message ? true : undefined} aria-describedby={`${id}-message-hint${errors.message ? ` ${id}-message-error` : ''}`} className={FIELD} />
              <p id={`${id}-message-hint`} className="text-xs text-muted-foreground">
                Shown above the content, as plain text{fromName ? `, as a message from ${fromName}` : ''}. {(MESSAGE_MAX - input.message.trim().length).toLocaleString('en')} characters left.
              </p>
              {fieldError('message')}
            </div>

            <p className="rounded-md border border-foreground/30 bg-muted/50 p-3 text-sm" data-testid="hand-out">
              <AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />
              {handOutWords({ access: input.access, password: input.access !== 'login_required' && !!input.password, people: people.emails.length, pinned: pin, until, what, environment })}
            </p>

            <p role="status" aria-live="polite" className="min-h-5 text-sm font-medium text-destructive">{problem && <><AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />{problem}</>}</p>

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button type="submit" className="h-11" disabled={busy}>{busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Making…</> : 'Make link'}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------

function ViewsDialog({ link, onClose, onCloseFocus }: { link: PreviewLink; onClose: () => void; onCloseFocus: (event: Event) => void }) {
  const [detail, setDetail] = useState<PreviewLinkDetail | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let alive = true;
    previewApi.get(link.id).then((d) => alive && setDetail(d)).catch((e) => alive && setProblem(problemWords(e, 'The views could not be loaded.')));
    return () => {
      alive = false;
    };
  }, [link.id]);
  const answered = detail?.views.filter((v) => v.feedback).length ?? 0;
  const people = detail && detail.access_type === 'email_allowlist' && !detail.reviewers_hidden ? peopleOf(detail) : [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" onCloseAutoFocus={onCloseFocus}>
        <DialogHeader>
          <DialogTitle>Views and responses of “{nameOf(link)}”</DialogTitle>
          <DialogDescription>{accessWords(link)} · {showsWords(link)}</DialogDescription>
        </DialogHeader>
        <div role="status" aria-live="polite" className="text-sm">
          {problem ? <p className="font-medium text-destructive"><AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />{problem}</p>
            : !detail ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading…</p>
            : <p>{openedWords(detail)}. {answered === 0 ? 'No responses yet.' : `${answered} ${answered === 1 ? 'response' : 'responses'}.`}{detail.view_count > detail.views.length && ` The latest ${detail.views.length} are listed.`}</p>}
        </div>
        {detail?.reviewers_hidden && <p className="text-sm text-muted-foreground">Who the reviewers are and what they wrote is shown to Editors and above.</p>}
        {people.length > 0 && (
          <section aria-labelledby="preview-people" className="space-y-2">
            <h3 id="preview-people" className="text-sm font-semibold">People who may open it</h3>
            <ul className="space-y-1 text-sm" aria-labelledby="preview-people">
              {people.map((person) => (
                <li key={person.email} className="flex flex-wrap justify-between gap-x-3 rounded-md border px-3 py-2">
                  <span className="break-words [overflow-wrap:anywhere]">{person.email}</span>
                  <span className={person.opened ? 'font-medium' : 'text-muted-foreground'}>{person.opened ? <><Check className="mr-1 inline h-4 w-4" aria-hidden />opened</> : 'not opened yet'}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {detail && detail.views.length > 0 && (
          <section aria-labelledby="preview-views" className="space-y-2">
            <h3 id="preview-views" className="text-sm font-semibold">Views and responses</h3>
            <ul className="space-y-2" aria-labelledby="preview-views">
              {detail.views.map((view, index) => (
                <li key={index} className="rounded-md border p-3 text-sm">
                  <p className="break-words [overflow-wrap:anywhere]">
                    <span className="font-semibold">{rowWords(view)}</span>
                    {view.feedback && <>: <span className="rounded border border-foreground/40 px-1.5 py-0.5 text-xs font-semibold">{verdictWords(view.feedback)}</span></>}
                    {!detail.reviewers_hidden && <> · {viewerWords(view)}</>}
                  </p>
                  <p className="text-xs text-muted-foreground"><Time iso={view.viewed_at} /></p>
                  {view.feedback_comment && <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{view.feedback_comment}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ link, busy, problem, onConfirm, onClose, onCloseFocus }: { link: PreviewLink; busy: boolean; problem: string; onConfirm: () => void; onClose: () => void; onCloseFocus: (event: Event) => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg" onCloseAutoFocus={onCloseFocus}>
        <DialogHeader>
          <DialogTitle>Delete “{nameOf(link)}”?</DialogTitle>
          <DialogDescription>Whoever has this link can no longer open it. Its views and responses are deleted with it. This cannot be undone.</DialogDescription>
        </DialogHeader>
        <p role="status" aria-live="polite" className="min-h-5 text-sm font-medium text-destructive">{problem && <><AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />{problem}</>}</p>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={busy}>Keep the link</Button>
          <Button type="button" variant="destructive" className="h-11" onClick={onConfirm} disabled={busy}>{busy ? 'Deleting…' : 'Delete link'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------

export function PreviewLinksCard({ item, what, canMake, isDemoVisitor = false, environment, fromName }: Props) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<string | null>(null);
  const [links, setLinks] = useState<PreviewLink[] | undefined>(undefined);
  const [facts, setFacts] = useState<{ canEmail: boolean; most: number; opens: 'page' | 'data'; teamLinks: boolean }>({ canEmail: true, most: 50, opens: 'page', teamLinks: true });
  const [error, setError] = useState<unknown>(null);
  const [said, setSaid] = useState('');
  const [making, setMaking] = useState(false);
  const [all, setAll] = useState(false);
  const [showExpired, setShowExpired] = useState(false);
  const [viewsOf, setViewsOf] = useState<PreviewLink | null>(null);
  const [deleting, setDeleting] = useState<PreviewLink | null>(null);
  const [copying, setCopying] = useState<PreviewLink | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState('');
  const itemKey = JSON.stringify(item);

  const opener = useOpener(() => box.current, ['new', 'all']);
  // Dialogs opened from inside the list of all links go back into that list
  const inner = useOpener(() => document.querySelector<HTMLElement>('[data-all-links]'), ['close-all']);

  const read = useCallback(async () => {
    try {
      const where = await previewApi.pathOf(JSON.parse(itemKey) as PreviewItem);
      const found = await previewApi.list(where);
      setBase(where);
      setLinks(found.links);
      setFacts({ canEmail: found.canEmail, most: found.most, opens: found.opens, teamLinks: found.teamLinks });
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [itemKey]);

  useEffect(() => {
    if (isDemoVisitor) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the list when the item changes
    void read();
  }, [read, isDemoVisitor]);

  // "Copied" on the button, for two seconds
  useEffect(() => {
    if (!copied) return;
    const soon = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(soon);
  }, [copied]);

  const live = useMemo(() => (links ?? []).filter((l) => isLive(l)), [links]);
  const expired = useMemo(() => (links ?? []).filter((l) => !isLive(l)), [links]);
  const full = live.length >= facts.most;
  const withheld = (links ?? []).some((l) => l.address_withheld);

  async function copy(link: PreviewLink) {
    if (!link.preview_url) return;
    if (await copyText(link.preview_url)) {
      setCopied(link.id);
      setSaid(`Copied the link “${nameOf(link)}”.`);
    } else {
      (all ? inner : opener).remember(`copy-${link.id}`);
      setCopying(link);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setDeleteProblem('');
    try {
      await previewApi.remove(deleting.id);
      setSaid(`Deleted the link “${nameOf(deleting)}”. It no longer opens.`);
      setDeleting(null);
      await read();
    } catch (e) {
      setDeleteProblem(problemWords(e, 'The link could not be deleted. Try again.', NO_PREVIEW_LINKS));
    } finally {
      setBusy(false);
    }
  }

  const rows = (list: PreviewLink[], from: ReturnType<typeof useOpener>) => list.map((link) => (
    <LinkRow
      key={link.id} link={link} canMake={canMake} busy={busy} copied={copied} onCopy={(l) => void copy(l)}
      onViews={(l) => { from.remember(`views-${l.id}`); setViewsOf(l); }}
      onDelete={(l) => { from.remember(`delete-${l.id}`); setDeleteProblem(''); setDeleting(l); }}
    />
  ));
  const closeFocus = (event: Event) => (all ? inner : opener).back(event);
  /** What applies to every link of the list, said once above it */
  const notes = (
    <>
      {withheld && <p className="text-sm text-muted-foreground">{NO_ADDRESSES}</p>}
      {facts.opens === 'data' && canMake && <p className="text-sm text-muted-foreground">{DATA_NOTE}</p>}
    </>
  );

  let body: ReactNode;
  if (isDemoVisitor) {
    body = <p className="text-sm text-muted-foreground">{DEMO_WORDS}</p>;
  } else if (links === undefined) {
    body = error ? (
      <div role="alert" className="space-y-2 text-sm text-destructive">
        <p>{problemWords(error, 'The preview links could not be loaded.')}</p>
        <Button type="button" variant="outline" className="h-11 text-foreground" onClick={() => { setError(null); void read(); }}>Try again</Button>
      </div>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the preview links…</p>
    );
  } else {
    body = (
      <div className="space-y-3">
        {live.length === 0 && <p className="text-sm text-muted-foreground">No preview links. A preview link shows this {what}&apos;s draft to someone without an account: a client, a reviewer.</p>}
        {live.length > 0 && notes}
        {live.length > 0 && <ul className="space-y-2" aria-label="Preview links">{rows(live.slice(0, SHOWN_IN_CARD), opener)}</ul>}
        <div className="flex flex-wrap gap-2">
          {canMake && (
            <Button type="button" className="h-11" data-action="new" disabled={full} onClick={() => { opener.remember('new'); setMaking(true); }}>
              <Link2 className="mr-2 h-4 w-4" aria-hidden />New preview link…
            </Button>
          )}
          {(live.length > SHOWN_IN_CARD || expired.length > 0) && (
            <Button type="button" variant="outline" className="h-11" data-action="all" onClick={() => { opener.remember('all'); setShowExpired(live.length <= SHOWN_IN_CARD); setAll(true); }}>
              {live.length > SHOWN_IN_CARD ? `Show all ${live.length} links` : `Show expired links (${expired.length})`}
            </Button>
          )}
        </div>
        {full && canMake && <p className="text-sm">An item can have at most {facts.most} preview links at a time. Delete one to make another.</p>}
        {!canMake && !withheld && <p className="text-sm text-muted-foreground">{NO_PREVIEW_LINKS}</p>}
      </div>
    );
  }

  return (
    <Card id="preview-links-card" ref={box} data-testid="preview-links-card">
      <CardHeader>
        <CardTitle id={titleId}>Preview links</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div role="region" aria-labelledby={titleId} tabIndex={-1} className="outline-none">{body}</div>
        {/* Always in the page: what is said after an action is read out. (While the list of all links is open,
            it is said there instead: that is where the person is.) */}
        <p role="status" aria-live="polite" className={cn(said && !all ? SAID : 'sr-only')} data-testid="preview-links-said">{!all && said}</p>
      </CardContent>

      {making && base && (
        <NewLinkDialog
          base={base} what={what} canEmail={facts.canEmail} opens={facts.opens} teamLinks={facts.teamLinks} environment={environment} fromName={fromNameOf(fromName)}
          onMade={(link) => { setSaid(`Made the link “${nameOf(link)}”.`); void read(); }}
          onClose={() => setMaking(false)} onCloseFocus={(e) => opener.back(e)}
        />
      )}

      {all && (
        <Dialog open onOpenChange={(open) => !open && setAll(false)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" onCloseAutoFocus={(e) => opener.back(e)}>
            <DialogHeader>
              <DialogTitle>Preview links of this {what}</DialogTitle>
              <DialogDescription>{live.length} {live.length === 1 ? 'link works' : 'links work'} now{expired.length > 0 ? `; ${expired.length} expired` : ''}.</DialogDescription>
            </DialogHeader>
            <div data-all-links className="space-y-3">
              {/* What was copied or deleted from this list is said in this list */}
              <p role="status" aria-live="polite" className={cn(said ? SAID : 'sr-only')} data-testid="all-links-said">{said}</p>
              {notes}
              {live.length > 0 ? <ul className="space-y-2" aria-label="Links that work now">{rows(live, inner)}</ul> : <p className="text-sm text-muted-foreground">No link works now.</p>}
              {expired.length > 0 && (
                <>
                  <Button type="button" variant="outline" className="h-11" aria-expanded={showExpired} onClick={() => setShowExpired((s) => !s)}>{showExpired ? 'Hide expired links' : `Show expired links (${expired.length})`}</Button>
                  {showExpired && <ul className="space-y-2" aria-label="Expired links">{rows(expired, inner)}</ul>}
                </>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" className="h-11" data-action="close-all" onClick={() => setAll(false)}>Close</Button>
              </DialogFooter>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {viewsOf && <ViewsDialog link={viewsOf} onClose={() => setViewsOf(null)} onCloseFocus={closeFocus} />}
      {deleting && <DeleteDialog link={deleting} busy={busy} problem={deleteProblem} onConfirm={() => void remove()} onClose={() => setDeleting(null)} onCloseFocus={closeFocus} />}
      {copying?.preview_url && (
        <Dialog open onOpenChange={(open) => !open && setCopying(null)}>
          <DialogContent className="sm:max-w-lg" onCloseAutoFocus={closeFocus}>
            <DialogHeader>
              <DialogTitle>Copy the link</DialogTitle>
              <DialogDescription>Your browser did not allow copying by itself. The link is selected below.</DialogDescription>
            </DialogHeader>
            <Address url={copying.preview_url} autoFocus note="Whoever has this link can open the preview. Send it only to the people it is for." />
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11" onClick={() => setCopying(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
