/**
 * The members-only example: the session cookie cannot be edited, the demo sign-in is off unless set up, the
 * token signed for the API is what the API checks, and a member's request is rendered apart from the cached site.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';

const SECRET = 'lwv_test-secret-0123456789abcdef0123456789abcdef';

beforeEach(() => {
  vi.stubEnv('LOOMWORK_VISITOR_SECRET', SECRET);
  vi.stubEnv('LOOMWORK_VISITOR_AUDIENCE', 'env_1');
  vi.stubEnv('DEMO_MEMBER_PASSPHRASE', 'a long demo passphrase');
  vi.stubEnv('DEMO_MEMBER_TAGS', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('the session cookie', () => {
  it('opens to what was sealed, for eight hours', async () => {
    const { sealSession, openSession } = await import('@/lib/members');
    const now = 1_800_000_000_000;
    const value = sealSession({ sub: 'user-7', tags: ['members', 'gold'] }, now);
    expect(openSession(value, now)).toEqual({ sub: 'user-7', tags: ['members', 'gold'], exp: 1_800_000_000 + 8 * 3600 });
    expect(openSession(value, now + 8 * 3600_000 - 1000)).not.toBeNull();
    expect(openSession(value, now + 8 * 3600_000)).toBeNull();
  });

  it('cannot be edited, forged or reused under another secret', async () => {
    const { sealSession, openSession } = await import('@/lib/members');
    const value = sealSession({ sub: 'user-7', tags: ['members'] });
    const [body, signature] = value.split('.') as [string, string];
    const more = Buffer.from(JSON.stringify({ sub: 'user-7', tags: ['members', 'staff'], exp: 9_999_999_999 })).toString('base64url');
    expect(openSession(`${more}.${signature}`)).toBeNull();
    expect(openSession(`${body}.${signature.slice(0, -2)}xx`)).toBeNull();
    expect(openSession(body)).toBeNull();
    expect(openSession(`${body}.${signature}.extra`)).toBeNull();
    expect(openSession('')).toBeNull();
    expect(openSession(undefined)).toBeNull();
    // Signed with the visitor secret itself (not the key derived from it): not a session
    expect(openSession(`${more}.${createHmac('sha256', SECRET).update(more).digest('base64url')}`)).toBeNull();
    vi.stubEnv('LOOMWORK_VISITOR_SECRET', 'lwv_another-secret-0123456789abcdef0123456789ab');
    expect(openSession(value)).toBeNull();
  });

  it('opens nothing while the members area is not set up', async () => {
    const { sealSession, openSession } = await import('@/lib/members');
    const value = sealSession({ sub: 'user-7', tags: ['members'] });
    vi.stubEnv('LOOMWORK_VISITOR_AUDIENCE', '');
    expect(openSession(value)).toBeNull();
  });

  it('is set so that scripts and other sites cannot use it', async () => {
    const { sessionCookie } = await import('@/lib/members');
    expect(sessionCookie('x')).toMatchObject({ name: 'lw_member', httpOnly: true, sameSite: 'lax', path: '/' });
    vi.stubEnv('NODE_ENV', 'production');
    expect(sessionCookie('x').secure).toBe(true);
  });
});

describe('the demo sign-in', () => {
  it('takes the passphrase and nothing else, and gives the demo tags', async () => {
    const { checkDemoSignIn } = await import('@/lib/members');
    expect(checkDemoSignIn('a long demo passphrase')).toEqual({ sub: 'demo-member', tags: ['members'] });
    for (const wrong of ['', 'a long demo passphras', 'A long demo passphrase', 'a long demo passphrase ', undefined, null, 5, ['a long demo passphrase']]) expect(checkDemoSignIn(wrong)).toBeNull();
    vi.stubEnv('DEMO_MEMBER_TAGS', 'gold, early-access');
    expect(checkDemoSignIn('a long demo passphrase')?.tags).toEqual(['gold', 'early-access']);
  });

  it('is off without a passphrase, with a short one, and while the members area is not set up', async () => {
    const { checkDemoSignIn } = await import('@/lib/members');
    vi.stubEnv('DEMO_MEMBER_PASSPHRASE', '');
    expect(checkDemoSignIn('')).toBeNull();
    vi.stubEnv('DEMO_MEMBER_PASSPHRASE', 'short');
    expect(checkDemoSignIn('short')).toBeNull();
    vi.stubEnv('DEMO_MEMBER_PASSPHRASE', 'a long demo passphrase');
    vi.stubEnv('LOOMWORK_VISITOR_SECRET', '');
    expect(checkDemoSignIn('a long demo passphrase')).toBeNull();
  });
});

describe('the token for the API', () => {
  it('is signed with the visitor secret for this environment, with the member\'s tags, for five minutes', async () => {
    const { visitorClaimsFor } = await import('@/lib/members');
    const token = await visitorClaimsFor({ sub: 'user-7', tags: ['members'], exp: 0 });
    const [head, body, signature] = token.split('.') as [string, string, string];
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(payload).toMatchObject({ sub: 'user-7', access: ['members'], aud: 'env_1' });
    expect(payload.exp - payload.iat).toBe(300);
    expect(signature).toBe(createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url'));
  });
});

describe('the proxy', () => {
  const site = () =>
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/seo/site/') ? { data: { locales: ['en', 'fr'], default_locale: 'en' } } : { data: [] }), { status: 200 }));
  const visit = async (path: string, cookie?: string) => {
    vi.stubEnv('LOOMWORK_API_URL', 'http://api.test');
    vi.stubEnv('LOOMWORK_READ_TOKEN', 'cms_read_' + 'a'.repeat(32));
    site();
    const { proxy } = await import('@/proxy');
    return proxy(new NextRequest(`http://site.test${path}`, cookie ? { headers: { cookie } } : undefined));
  };
  const rewrittenTo = (res: Response) => (res.headers.get('x-middleware-rewrite') ? new URL(res.headers.get('x-middleware-rewrite')!).pathname : null);

  it('sends a member\'s request to the per-visitor render, never cached; anyone else gets the cached site', async () => {
    const member = await visit('/guides/pricing', 'lw_member=anything');
    expect(rewrittenTo(member)).toBe('/en/members-view/guides/pricing');
    expect(member.headers.get('cache-control')).toBe('private, no-store');
    expect(rewrittenTo(await visit('/', 'lw_member=anything'))).toBe('/en/members-view');
    expect(rewrittenTo(await visit('/fr/guides/prix', 'lw_member=anything'))).toBe('/fr/members-view/guides/prix');

    const anyone = await visit('/guides/pricing');
    expect(rewrittenTo(anyone)).toBe('/en/guides/pricing');
    expect(anyone.headers.get('cache-control')).toBeNull();
    expect(rewrittenTo(await visit('/guides/pricing', 'other=1'))).toBe('/en/guides/pricing');
  });

  it('leaves the site\'s own routes as they are, and the member tree cannot be opened by its address', async () => {
    for (const own of ['/members', '/contact', '/shop/kettle', '/privacy']) expect(rewrittenTo(await visit(own, 'lw_member=x')), own).toBe(`/en${own}`);
    for (const direct of ['/members-view/guides/pricing', '/en/members-view/guides/pricing', '/fr/members-view', '/members-view']) {
      expect((await visit(direct)).status, direct).toBe(404);
      expect((await visit(direct, 'lw_member=x')).status, direct).toBe(404);
    }
  });

  it('does nothing for a member cookie while the members area is not set up', async () => {
    vi.stubEnv('LOOMWORK_VISITOR_SECRET', '');
    expect(rewrittenTo(await visit('/guides/pricing', 'lw_member=anything'))).toBe('/en/guides/pricing');
  });
});
