/**
 * The public preview page (spec 083, step 3): what a preview link opens for a person without an account.
 *
 * It is outside the dashboard: no shell, no navigation, no Admin data. It reads one thing, the link, from the CMS
 * API's public preview routes, on the server. No session is looked at, except for a team link, and then only
 * after the API has said the link needs one (`@/lib/preview-page/member`). The link's token is in this page's
 * address and nowhere else: not in the title, not in what the page links to, not in anything it logs.
 * The middleware marks every answer no-store, noindex, no-referrer and unframeable (`previewPageHeaders`).
 *
 * Before the link has let someone in (the password and code gates, the sign-in prompt, every closed state) the
 * page says nothing about the item, the team or who sent it.
 */
import type { Metadata } from 'next';
import { cache, type ReactNode } from 'react';
import { cookies, headers } from 'next/headers';
import { EmailCodeForm, FeedbackForm, LocalTime, PasswordForm, RetryAt, SignOutAndReturn } from '@/components/preview-page/forms';
import { openPreview, visitorOf, type PreviewContent, type Refusal } from '@/lib/preview-page/api';
import { openForMember, type MemberRefusal } from '@/lib/preview-page/member';
import { PREVIEW_TOKEN } from '@/lib/preview-page/paths';
import { PREVIEW_COOKIE, readKept } from '@/lib/preview-page/seal';
import { contentOf, type ShownLine, type ShownNode } from '@/lib/preview-page/view';
import { closedWords, contentWords, emptyWords, fromWords, GATE_WORDS, KIND_WORDS, langOf, languageWords, sharedWords, versionWords, whatWords, type Reviewer } from '@/lib/preview-page/words';

export const dynamic = 'force-dynamic';

type Closed = Exclude<Refusal, { kind: 'needs' }>;
type Loaded =
  | { state: 'content'; content: PreviewContent; who: Reviewer; responded: boolean }
  | { state: 'password' }
  | { state: 'code' }
  | { state: 'members'; why: MemberRefusal }
  | { state: 'closed'; refusal: Closed; since: number };

/** What this request shows. Once per request: the page and its title read the same answer (and one view is counted). */
const load = cache(async (token: string): Promise<Loaded> => {
  const since = Date.now();
  if (!PREVIEW_TOKEN.test(token)) return { state: 'closed', refusal: { kind: 'gone' }, since };
  const requestHeaders = await headers();
  const kept = readKept(token, (await cookies()).get(PREVIEW_COOKIE)?.value);
  const opened = await openPreview(token, { ...(kept.password && { password: kept.password }), ...(kept.pass && { pass: kept.pass }) }, visitorOf(requestHeaders));
  if (opened.ok) return { state: 'content', content: opened.content, who: kept.pass ? 'list' : 'public', responded: !kept.pass && !!kept.response };
  if (opened.kind !== 'needs') return { state: 'closed', refusal: opened, since };
  if (opened.needs === 'password') return { state: 'password' };
  if (opened.needs === 'email_verification') return { state: 'code' };
  // The only place a session is read, and only now that the API has said this link is for the team
  const member = await openForMember(token, requestHeaders);
  if (member.ok) return { state: 'content', content: member.content, who: 'team', responded: false };
  if (member.why === 'expired' || member.why === 'gone' || member.why === 'unavailable') return { state: 'closed', refusal: { kind: member.why }, since };
  return { state: 'members', why: member.why };
});

const MEMBER_TITLES: Record<string, string> = { 'signed-out': 'Sign in', 'finish-sign-in': 'Finish signing in', 'not-a-member': 'Not for your account' };

/** A title for each state, without the link's address. (The item's own title only once the link has let the reader in.) */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const loaded = await load((await params).token);
  const state =
    loaded.state === 'content' ? loaded.content.title || 'Draft'
    : loaded.state === 'password' ? 'Password needed'
    : loaded.state === 'code' ? 'For invited people'
    : loaded.state === 'members' ? (MEMBER_TITLES[loaded.why] ?? 'Sign in')
    : closedWords(loaded.refusal).title;
  return {
    title: { absolute: `${state} · Preview` },
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: 'no-referrer',
  };
}

/** `ended`: a state with no draft behind it shows the badge alone */
function Shell({ children, ended = false }: { children: ReactNode; ended?: boolean }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b bg-muted/40">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <span className="rounded border border-foreground/40 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide">Preview</span>
          {!ended && <p className="text-sm">This is a preview of a draft. It is not what is on the site.</p>}
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:py-10">{children}</main>
    </div>
  );
}

function Notice({ heading, children, ended = false }: { heading: string; children: ReactNode; ended?: boolean }) {
  return (
    <Shell ended={ended}>
      <h1 className="font-display text-2xl font-semibold">{heading}</h1>
      <div className="space-y-4 text-base">{children}</div>
    </Shell>
  );
}

const button = 'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

function ClosedPage({ refusal, token, since }: { refusal: Closed; token: string; since: number }) {
  const words = closedWords(refusal);
  return (
    <Notice heading={words.heading} ended>
      <p>
        {words.text}
        {words.retry && <> <RetryAt seconds={refusal.kind === 'limited' ? refusal.retryAfter : null} since={since} /></>}
      </p>
      {/* The same address again: the page's own, so nothing new is told to anyone */}
      {words.retry && PREVIEW_TOKEN.test(token) && <p><a className={quiet} href={`/preview/${token}`} rel="nofollow">Try again</a></p>}
    </Notice>
  );
}

function ForMembers({ why, token }: { why: MemberRefusal; token: string }) {
  if (why === 'signed-out') {
    return (
      <Notice heading="Sign in to open this preview" ended>
        <p>{GATE_WORDS}</p>
        <p>This preview is for members of the team that shared it. Sign in with your account and you come back here.</p>
        {/* A plain link on purpose: it leads to the sign-in page by way of a cookie, so the address of this link is not passed on */}
        <p><a className={button} href={`/preview/${token}/sign-in`} rel="nofollow">Sign in</a></p>
      </Notice>
    );
  }
  if (why === 'finish-sign-in') {
    return (
      <Notice heading="Finish signing in first" ended>
        <p>This preview belongs to a team that asks for two-step sign-in. Finish that, then open the link again.</p>
        <p><a className={button} href="/dashboard">Continue signing in</a></p>
      </Notice>
    );
  }
  return (
    <Notice heading="This preview is not for your account" ended>
      <p>You are signed in, but this preview is for members of the team that shared it. If you have another account, sign out here and sign in with that one.</p>
      <SignOutAndReturn action={`/preview/${token}`} />
    </Notice>
  );
}

function LineText({ line }: { line: ShownLine }) {
  return (
    <>
      {line.label && <span className="font-medium">{line.label}{line.text ? ': ' : ''}</span>}
      {line.picture ? (
        // Only a picture kept in this installation's own media storage is loaded; under it, what it is
        <span className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- next/image is not used in the Admin UI */}
          <img src={line.picture.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="mb-1 block max-h-56 max-w-full rounded border" />
          <span className="text-sm text-muted-foreground">{line.picture.caption}</span>
        </span>
      ) : line.heading ? <strong className="font-semibold">{line.text}</strong> : line.text}
    </>
  );
}

const TEXT = 'break-words text-base leading-relaxed [overflow-wrap:anywhere]';

/** Rows and sections as lists inside lists: what belongs to a row is under it */
function Tree({ nodes }: { nodes: ShownNode[] }) {
  return (
    <ul className="space-y-1.5">
      {nodes.map((node, index) => (
        <li key={index} className={TEXT}>
          <LineText line={node} />
          {node.children.length > 0 && <div className="mt-1.5 border-l-2 pl-3"><Tree nodes={node.children} /></div>}
        </li>
      ))}
    </ul>
  );
}

function Content({ content, token, who, responded }: { content: PreviewContent; token: string; who: Reviewer; responded: boolean }) {
  const { sections, empty } = contentOf(content);
  const kind = KIND_WORDS[content.content_type] ?? 'item';
  const lang = langOf(content.locale);
  const shared = sharedWords(content.preview.from);
  const emptyLine = emptyWords(empty);
  return (
    <Shell>
      <div className="space-y-2">
        {content.preview.title && <p className="text-sm font-medium text-muted-foreground">{content.preview.title}</p>}
        <h1 lang={lang} className="break-words font-display text-2xl font-semibold sm:text-3xl [overflow-wrap:anywhere]">{content.title || `Untitled ${kind}`}</h1>
      </div>

      {content.preview.message ? (
        <section aria-labelledby="preview-from" className="rounded-lg border-l-4 border-primary bg-muted/40 p-4">
          <h2 id="preview-from" className="text-sm font-semibold">{fromWords(content.preview.from)}</h2>
          <p className="mt-1 whitespace-pre-wrap break-words text-base [overflow-wrap:anywhere]">{content.preview.message}</p>
        </section>
      ) : shared ? <p className="rounded-lg border-l-4 border-primary bg-muted/40 p-4 text-base">{shared}</p> : null}

      <section aria-label="About this preview">
        <h2 className="sr-only">About this preview</h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border p-4 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-medium">What this is</dt>
          <dd>{whatWords(kind, content.status, content.version_number, content.preview.pinned === true)}</dd>
          <dt className="font-medium">What you see</dt>
          <dd>{versionWords(content.version_number, content.preview.pinned === true)}</dd>
          <dt className="font-medium">Language</dt>
          <dd>{languageWords(content.locale)}</dd>
          <dt className="font-medium">Last saved</dt>
          <dd><LocalTime iso={content.last_modified} /></dd>
          {content.preview.expires_at && (
            <>
              <dt className="font-medium">Link works until</dt>
              <dd><LocalTime iso={content.preview.expires_at} /></dd>
            </>
          )}
        </dl>
      </section>

      <section aria-labelledby="preview-content" className="space-y-5">
        <div className="space-y-1">
          <h2 id="preview-content" className="font-display text-lg font-semibold">Content</h2>
          <p className="text-sm text-muted-foreground">{contentWords(kind)}</p>
        </div>
        {sections.length === 0 && <p className="text-muted-foreground">This {kind} has no content yet.</p>}
        <div lang={lang} className="space-y-5">
          {sections.map((section) => (
            <div key={section.field} className="space-y-1.5 border-t pt-4">
              <h3 lang="en" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{section.label}</h3>
              {section.tree ? <Tree nodes={section.tree} /> : <div className="space-y-1.5">{section.lines.map((line, index) => <p key={index} className={TEXT}><LineText line={line} /></p>)}</div>}
            </div>
          ))}
        </div>
        {emptyLine && <p className="border-t pt-4 text-sm text-muted-foreground">{emptyLine}</p>}
      </section>

      <FeedbackForm action={`/preview/${token}`} who={who} responded={responded} />
    </Shell>
  );
}

export default async function PreviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const loaded = await load(token);
  if (loaded.state === 'content') return <Content content={loaded.content} token={token} who={loaded.who} responded={loaded.responded} />;
  if (loaded.state === 'closed') return <ClosedPage refusal={loaded.refusal} token={token} since={loaded.since} />;
  if (loaded.state === 'members') return <ForMembers why={loaded.why} token={token} />;
  if (loaded.state === 'password') {
    return (
      <Notice heading="This preview needs a password" ended>
        <p>{GATE_WORDS}</p>
        <p>The person who sent you the link has the password. It is not in the link itself.</p>
        <PasswordForm action={`/preview/${token}`} />
      </Notice>
    );
  }
  return (
    <Notice heading="This preview is for invited people" ended>
      <p>{GATE_WORDS}</p>
      <EmailCodeForm action={`/preview/${token}`} />
    </Notice>
  );
}
