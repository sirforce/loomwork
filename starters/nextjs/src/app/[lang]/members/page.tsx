import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/PageRenderer';
import { getIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { toMetadata } from '@/lib/metadata';
import { members } from '@/lib/members';
import { activeMember, memberItems } from '@/lib/members-content';
import { siteChrome, siteSeo } from '@/lib/loomwork/site-pages';

const PATH = '/members';
const ERRORS: Record<string, string> = { wrong: 'That passphrase is not right.', off: 'The demo sign-in is switched off on this site.' };

/**
 * /members: sign in, and what signing in opens. An example: the sign-in is one shared passphrase
 * (DEMO_MEMBER_PASSPHRASE), there to be replaced by your own. Off (404) until LOOMWORK_VISITOR_SECRET and
 * LOOMWORK_VISITOR_AUDIENCE are set. Never cached: it depends on who is asking.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const index = await getIndex();
  return toMetadata(siteSeo(index, { title: 'Members', path: PATH, demo: config.demo, noindex: true }));
}

export default async function MembersRoute({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ error?: string }> }) {
  const index = await getIndex();
  if (!members.enabled() || (await params).lang !== index.defaultLocale) notFound();
  const member = await activeMember();
  const error = ERRORS[(await searchParams).error ?? ''];
  const items = member ? await memberItems() : [];
  return (
    <SiteShell chrome={siteChrome(index, PATH, config.demo, config.demoLinks)} seo={siteSeo(index, { title: 'Members', path: PATH, demo: config.demo, noindex: true })}>
      <article className="container container--narrow section doc">
        <h1>Members</h1>
        {member ? (
          <>
            <p className="lede">You are signed in. Pages for members now appear across the site, at their own addresses.</p>
            {items.length > 0 ? (
              <ul>
                {items.map((item) => (
                  <li key={item.href}>
                    <a href={item.href}>{item.title}</a>
                  </li>
                ))}
              </ul>
            ) : (
              <p>There is nothing for members yet. Restrict a page in the Admin UI (Visitor access, tag &ldquo;{members.demoTags()[0]}&rdquo;) and it shows up here.</p>
            )}
            <form method="post" action="/api/members/sign-out">
              <button className="button" type="submit">
                Sign out
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="lede">Some pages on this site are for members. Sign in to read them.</p>
            {error && <p role="alert">{error}</p>}
            {members.demoPassphrase() ? (
              <form method="post" action="/api/members/sign-in">
                <p>
                  <label htmlFor="passphrase">Passphrase</label>
                  <br />
                  <input id="passphrase" name="passphrase" type="password" autoComplete="current-password" required />
                </p>
                <button className="button button--primary" type="submit">
                  Sign in
                </button>
              </form>
            ) : (
              <p>This site has no sign-in connected yet.</p>
            )}
          </>
        )}
      </article>
    </SiteShell>
  );
}
