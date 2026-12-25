/**
 * A team preview link (`login_required`), opened on the public preview page by a signed-in member (spec 083,
 * step 3). This is the only part of the preview page that looks at an Admin session, and it is called only after
 * the API has said that the link needs a login: for every other link no session is read at all.
 *
 * The order matters. Nothing of the link is shown before all of it holds:
 * 1. there is a live session (else: "sign in");
 * 2. the API says, to this server only, which environment the link belongs to;
 * 3. the person holds a role in that environment (super admins included; the demo visitor never), and has
 *    passed two-factor sign-in if the tenant asks for it;
 * 4. the API, called with that environment's key and the person's signed identity, opens the link, and records
 *    the view as theirs.
 * A signed-in person who is not a member learns only that: not the item, the tenant, or whether the link is live.
 */
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';
import { getProxyKey } from '@/lib/environment-keys';
import { identityHeaders, tenantHeaders } from '@/lib/actor-headers';
import { isDemoVisitor } from '@/lib/demo-visitor';
import { sessionToken, tenantEntryRefusal } from '@/lib/two-factor/gate';
import { apiBase, type PreviewContent, type Verdict } from './api';

export type MemberRefusal = 'signed-out' | 'not-a-member' | 'finish-sign-in' | 'gone' | 'expired' | 'unavailable';
export type MemberOpened = { ok: true; content: PreviewContent } | { ok: false; why: MemberRefusal };

interface Entry {
  key: string;
  headers: Record<string, string>;
}

/** Steps 1 to 3: the key and signed identity to call the API with, or why not */
async function enter(token: string, requestHeaders: Headers): Promise<{ ok: true; entry: Entry } | { ok: false; why: MemberRefusal }> {
  let session: Awaited<ReturnType<typeof auth.api.getSession>> = null;
  try {
    // Not from the cookie's cached copy: a session that was ended elsewhere is ended here (as the middleware's gate reads it)
    session = await auth.api.getSession({ headers: requestHeaders, query: { disableCookieCache: true } });
  } catch {
    session = null;
  }
  // No user, or no session token to check two-factor standing with: not signed in
  if (!session?.user?.id || !sessionToken(session)) return { ok: false, why: 'signed-out' };
  if (await isDemoVisitor(session.user.id)) return { ok: false, why: 'not-a-member' };

  const secret = process.env.PROVISIONING_SECRET;
  if (!secret) return { ok: false, why: 'unavailable' };
  let environmentId: string | null = null;
  try {
    const res = await fetch(`${apiBase()}/v2/internal/preview-links/locate/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    // Not a live team link: to someone who is not known to be a member yet, that is all there is to say
    if (res.status === 404) return { ok: false, why: 'not-a-member' };
    if (!res.ok) return { ok: false, why: 'unavailable' };
    const id = ((await res.json()) as { data?: { environment_id?: unknown } }).data?.environment_id;
    environmentId = typeof id === 'string' ? id : null;
  } catch {
    return { ok: false, why: 'unavailable' };
  }
  if (!environmentId) return { ok: false, why: 'not-a-member' };

  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment) return { ok: false, why: 'not-a-member' };
  const permission = await checkPermission(session.user.id, environment.tenantId, environment.id, 'VIEWER');
  if (!permission.allowed) return { ok: false, why: 'not-a-member' };
  // Spec 069: a tenant that requires two-factor sign-in is not entered without it, through this door either
  if (await tenantEntryRefusal(sessionToken(session), environment.tenantId)) return { ok: false, why: 'finish-sign-in' };

  const key = await getProxyKey(environment.id, 'WRITE');
  if (!key) return { ok: false, why: 'unavailable' };
  return {
    ok: true,
    entry: {
      key,
      headers: {
        ...identityHeaders({ email: session.user.email, id: session.user.id, role: permission.role ?? 'VIEWER', superAdmin: permission.superAdmin === true, environmentId: environment.id }),
        ...tenantHeaders(environment.tenantId, environment.id),
      },
    },
  };
}

async function call(entry: Entry, path: string, body: unknown): Promise<Response | null> {
  try {
    return await fetch(`${apiBase()}/v2/preview/${path}`, {
      method: 'POST',
      headers: { ...entry.headers, Authorization: `Bearer ${entry.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return null;
  }
}

const whyOf = (res: Response | null): MemberRefusal => (!res ? 'unavailable' : res.status === 404 ? 'gone' : res.status === 410 ? 'expired' : res.status === 403 ? 'not-a-member' : 'unavailable');

export async function openForMember(token: string, requestHeaders: Headers): Promise<MemberOpened> {
  const entered = await enter(token, requestHeaders);
  if (!entered.ok) return entered;
  const res = await call(entered.entry, 'open/', { token });
  if (res?.status === 200) {
    const content = ((await res.json()) as { data?: PreviewContent }).data;
    if (content && typeof content.fields === 'object') return { ok: true, content };
    return { ok: false, why: 'unavailable' };
  }
  return { ok: false, why: whyOf(res) };
}

export async function memberFeedback(token: string, requestHeaders: Headers, input: { feedback: Verdict; comment?: string }): Promise<{ ok: true } | { ok: false; why: MemberRefusal }> {
  const entered = await enter(token, requestHeaders);
  if (!entered.ok) return entered;
  const res = await call(entered.entry, 'open/feedback/', { token, ...input });
  return res?.status === 201 ? { ok: true } : { ok: false, why: whyOf(res) };
}
