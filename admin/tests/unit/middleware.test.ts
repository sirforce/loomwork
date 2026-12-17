import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../../src/middleware';

const withSession = (url: string, method = 'GET') => {
  const req = new NextRequest(url, { method });
  req.cookies.set('better-auth.session_token', 'x');
  return req;
};

// next.config sets skipTrailingSlashRedirect, so the middleware owns this behavior
describe('middleware trailing slash handling', () => {
  it('redirects page URLs with a trailing slash to the slashless URL', () => {
    const res = middleware(withSession('http://localhost:3801/content/media/?tab=grid'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('http://localhost:3801/content/media?tab=grid');
  });

  it('redirects public paths with a trailing slash too', () => {
    const res = middleware(new NextRequest('http://localhost:3801/login/'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('http://localhost:3801/login');
  });

  it('keeps the trailing slash on CMS proxy requests, which the CMS API requires', () => {
    const res = middleware(withSession('http://localhost:3801/api/cms/media/abc/', 'DELETE'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.status).toBe(200);
  });

  it('leaves the root path alone', () => {
    const res = middleware(withSession('http://localhost:3801/'));
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('session detection', () => {
  const page = (cookie: string | null, base = 'https://cms.example.test') => {
    const req = new NextRequest(`${base}/dashboard`);
    if (cookie) req.cookies.set(cookie, 'token.sig');
    return middleware(req);
  };

  it('over HTTPS, finds the __Secure- prefixed session cookie (otherwise sign-in loops back to /login)', () => {
    const res = page('__Secure-better-auth.session_token');
    expect(res.headers.get('location')).toBeNull();
  });

  it('over HTTP, finds the plain session cookie', () => {
    expect(page('better-auth.session_token', 'http://localhost:3801').headers.get('location')).toBeNull();
  });

  it('without a session cookie, sends the visitor to sign in', () => {
    expect(page(null).headers.get('location')).toMatch(/\/login\?callbackUrl=%2Fdashboard$/);
  });
});
