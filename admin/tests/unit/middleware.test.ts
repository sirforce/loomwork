import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// Spec 069: the two-factor gate reads the database; here it answers what a test tells it to
const gate = vi.hoisted(() => ({ refusal: null as null | { action: 'verify' | 'enrol' | 'sign-in'; reason: string; url: string }, asked: [] as Array<{ pathname: string; cookie: string | null; environmentHeader: string | null }> }));
vi.mock('@/lib/two-factor/gate', () => ({
  gateRequest: async (input: { pathname: string; headers: Headers; environmentHeader: string | null }) => {
    gate.asked.push({ pathname: input.pathname, cookie: input.headers.get('cookie'), environmentHeader: input.environmentHeader });
    return gate.refusal;
  },
  refusalBody: (r: { action: string; reason: string; url: string }) => (r.action === 'sign-in' ? { error: 'Unauthorized', code: 'SESSION_ENDED' } : { error: r.reason, code: 'TWO_FACTOR_REQUIRED', action: r.action, url: r.url }),
  refusalStatus: (r: { action: string }) => (r.action === 'sign-in' ? 401 : 403),
}));

import { middleware } from '../../src/middleware';

beforeEach(() => {
  gate.refusal = null;
  gate.asked.length = 0;
});

const withSession = (url: string, method = 'GET') => {
  const req = new NextRequest(url, { method });
  req.cookies.set('better-auth.session_token', 'x');
  return req;
};

// next.config sets skipTrailingSlashRedirect, so the middleware owns this behavior
describe('middleware trailing slash handling', () => {
  it('redirects page URLs with a trailing slash to the slashless URL', async () => {
    const res = await middleware(withSession('http://localhost:3801/content/media/?tab=grid'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('http://localhost:3801/content/media?tab=grid');
  });

  it('redirects public paths with a trailing slash too', async () => {
    const res = await middleware(new NextRequest('http://localhost:3801/login/'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('http://localhost:3801/login');
  });

  it('keeps the trailing slash on CMS proxy requests, which the CMS API requires', async () => {
    const res = await middleware(withSession('http://localhost:3801/api/cms/media/abc/', 'DELETE'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.status).toBe(200);
  });

  it('leaves the root path alone', async () => {
    const res = await middleware(withSession('http://localhost:3801/'));
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('session detection', () => {
  const page = (cookie: string | null, base = 'https://cms.example.test') => {
    const req = new NextRequest(`${base}/dashboard`);
    if (cookie) req.cookies.set(cookie, 'token.sig');
    return middleware(req);
  };

  it('over HTTPS, finds the __Secure- prefixed session cookie (otherwise sign-in loops back to /login)', async () => {
    const res = await page('__Secure-better-auth.session_token');
    expect(res.headers.get('location')).toBeNull();
  });

  it('over HTTP, finds the plain session cookie', async () => {
    expect((await page('better-auth.session_token', 'http://localhost:3801')).headers.get('location')).toBeNull();
  });

  it('without a session cookie, sends the visitor to sign in', async () => {
    expect((await page(null)).headers.get('location')).toMatch(/\/login\?callbackUrl=%2Fdashboard$/);
  });
});

// Spec 068
describe('middleware and review action links', () => {
  const TOKEN = `v1.1800000000.${'a'.repeat(43)}`;

  it('sends a signed-out reviewer to sign in and back to the same link, with its two parameters only', async () => {
    const res = await middleware(new NextRequest(`http://localhost:3801/open/env-1/content/forms/f1/entries/s1?decide=approve&t=${TOKEN}&x=1`));
    const login = new URL(res.headers.get('location')!);
    expect(login.pathname).toBe('/login');
    expect(login.searchParams.get('callbackUrl')).toBe(`/open/env-1/content/forms/f1/entries/s1?decide=approve&t=${TOKEN}`);
  });

  it('keeps no query string for other pages, or for a link that is not well formed', async () => {
    const other = await middleware(new NextRequest(`http://localhost:3801/content/pages?decide=approve&t=${TOKEN}`));
    expect(new URL(other.headers.get('location')!).searchParams.get('callbackUrl')).toBe('/content/pages');
    const bad = await middleware(new NextRequest('http://localhost:3801/open/env-1/content/forms/f1/entries/s1?decide=approve&t=nope'));
    expect(new URL(bad.headers.get('location')!).searchParams.get('callbackUrl')).toBe('/open/env-1/content/forms/f1/entries/s1');
  });

  it('keeps a review note id through sign-in, and nothing else of the query string (spec 071)', async () => {
    const callback = async (url: string) => new URL((await middleware(new NextRequest(url))).headers.get('location')!).searchParams.get('callbackUrl');
    expect(await callback('http://localhost:3801/open/env-1/content/pages/landing/launch?note=cmxnote01&utm=1&next=https://evil.example')).toBe('/open/env-1/content/pages/landing/launch?note=cmxnote01');
    expect(await callback('http://localhost:3801/content/posts/news?note=cmxnote01')).toBe('/content/posts/news?note=cmxnote01');
    for (const bad of ['../x', 'a%26b%3D1', 'x'.repeat(41), '']) expect(await callback(`http://localhost:3801/open/env-1/content/posts/news?note=${bad}`)).toBe('/open/env-1/content/posts/news');
  });

  it('lets the CMS API\'s signed question through without a session (the route checks the signature)', async () => {
    const res = await middleware(new NextRequest('http://admin.internal:3801/api/internal/reviewers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });
});


// Spec 069
describe('middleware and two-factor sign-in', () => {
  const signedIn = (url: string, init: { method?: string; headers?: Record<string, string> } = {}) => {
    const req = new NextRequest(url, init);
    req.cookies.set('better-auth.session_token', 'token.sig');
    return req;
  };

  it('asks the rule for every request that has a session, with its address, its headers as they came and the environment header', async () => {
    await middleware(signedIn('http://localhost:3801/content/pages'));
    await middleware(signedIn('http://localhost:3801/api/cms/v2/pages/', { headers: { 'x-loomwork-environment': 'env_a_dev' } }));
    expect(gate.asked).toEqual([
      { pathname: '/content/pages', cookie: 'better-auth.session_token=token.sig', environmentHeader: null },
      { pathname: '/api/cms/v2/pages/', cookie: 'better-auth.session_token=token.sig', environmentHeader: 'env_a_dev' },
    ]);
  });

  it('sends a page to the page that settles it, and back afterwards', async () => {
    gate.refusal = { action: 'verify', reason: 'This session has not given its second factor yet', url: '/two-factor' };
    const res = await middleware(signedIn('http://localhost:3801/content/pages?tab=1'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3801/two-factor?callbackUrl=%2Fcontent%2Fpages');
    gate.refusal = { action: 'enrol', reason: 'This tenant requires two-factor sign-in', url: '/two-factor/setup' };
    expect((await middleware(signedIn('http://localhost:3801/t/acme/e/dev/content/pages'))).headers.get('location')).toBe('http://localhost:3801/two-factor/setup?callbackUrl=%2Ft%2Facme%2Fe%2Fdev%2Fcontent%2Fpages');
  });

  it('refuses an API call with 403 and what to do, whatever the method, and never passes it on', async () => {
    gate.refusal = { action: 'enrol', reason: 'This tenant requires two-factor sign-in', url: '/two-factor/setup' };
    for (const [url, method] of [
      ['http://localhost:3801/api/tenants/t1/members', 'GET'],
      ['http://localhost:3801/api/cms/v2/pages/', 'GET'],
      ['http://localhost:3801/api/forms/f1', 'DELETE'],
      ['http://localhost:3801/api/session/context', 'GET'],
    ] as const) {
      const res = await middleware(signedIn(url, { method, headers: { origin: 'http://localhost:3801' } }));
      expect(res.status, url).toBe(403);
      expect(await res.json()).toEqual({ error: 'This tenant requires two-factor sign-in', code: 'TWO_FACTOR_REQUIRED', action: 'enrol', url: '/two-factor/setup' });
    }
  });

  it('a session that has ended is signed out at once: pages go to sign in, API calls get 401', async () => {
    gate.refusal = { action: 'sign-in', reason: 'Your session has ended. Sign in again.', url: '/login' };
    const page = await middleware(signedIn('http://localhost:3801/content/pages'));
    expect(page.headers.get('location')).toBe('http://localhost:3801/login?callbackUrl=%2Fcontent%2Fpages');
    const call = await middleware(signedIn('http://localhost:3801/api/session/context'));
    expect(call.status).toBe(401);
    expect(await call.json()).toEqual({ error: 'Unauthorized', code: 'SESSION_ENDED' });
  });

  it('does not ask for someone who is not signed in, or on a public page', async () => {
    gate.refusal = { action: 'verify', reason: 'x', url: '/two-factor' };
    expect((await middleware(new NextRequest('http://localhost:3801/content/pages'))).headers.get('location')).toMatch(/\/login\?/);
    expect((await middleware(signedIn('http://localhost:3801/login'))).status).toBe(200);
    expect((await middleware(new NextRequest('http://localhost:3801/api/auth-config'))).status).toBe(200);
    // The code page, between a correct password and the session: no session cookie yet, and not sent to sign in
    const codePage = await middleware(new NextRequest('http://localhost:3801/two-factor?callbackUrl=%2Fcontent'));
    expect(codePage.status).toBe(200);
    expect(codePage.headers.get('location')).toBeNull();
    expect(gate.asked).toEqual([]);
  });
});
