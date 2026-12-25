/**
 * Which addresses the public preview page answers at, and what may be sent to them (spec 083, step 3). The page
 * is public on purpose; this file is the proof that nothing else became public with it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const gate = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock('@/lib/two-factor/gate', () => ({
  gateRequest: async (input: { pathname: string }) => {
    gate.asked.push(input.pathname);
    return null;
  },
  refusalBody: () => ({}),
  refusalStatus: () => 403,
}));

import { middleware } from '../../../src/middleware';
import { allowPreviewRequest, previewPageHeaders, previewPath } from '../../../src/lib/preview-page/paths';

const TOKEN = 'Abc_def-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabc';
const ORIGIN = 'https://admin.example.test';
beforeEach(() => {
  gate.asked.length = 0;
});

describe('previewPath', () => {
  it('knows the page, its five actions and the way back from sign-in', () => {
    expect(previewPath(`/preview/${TOKEN}`)).toEqual({ token: TOKEN, action: 'page' });
    for (const action of ['unlock', 'code', 'verify', 'feedback', 'sign-in']) expect(previewPath(`/preview/${TOKEN}/${action}`)).toEqual({ token: TOKEN, action });
    expect(previewPath('/preview/return')).toEqual({ token: null, action: 'return' });
  });

  it.each([
    '/preview', '/preview/', '/previews', `/previewx/${TOKEN}`, `/preview-links/${TOKEN}`, '/preview/short', `/preview/${'a'.repeat(101)}`,
    `/preview/${TOKEN}/`, `/preview/${TOKEN}/content`, `/preview/${TOKEN}/unlock/extra`, `/preview/${TOKEN}/Unlock`, `/preview/${TOKEN}/..`,
    `/preview/${TOKEN}%2F..%2Fcontent`, `/preview/${TOKEN}/%2e%2e/content`, `/preview/${TOKEN}.json`, `/preview/${TOKEN}?x`, `/preview/${TOKEN}#x`,
    `/preview//${TOKEN}`, `//preview/${TOKEN}`, `/x/preview/${TOKEN}`, `/api/preview/${TOKEN}`, '/preview/return/', '/preview/return/x', '/preview/returnx',
    `/preview/${TOKEN.slice(0, 30)} ${TOKEN.slice(30)}`, `/preview/${TOKEN}\\content`, `/preview/${TOKEN};jsessionid=1`,
  ])('is not a preview address: %s', (path) => {
    expect(previewPath(path)).toBeNull();
  });
});

describe('the middleware', () => {
  const get = (path: string, init: { method?: string; headers?: Record<string, string>; session?: boolean } = {}) => {
    const req = new NextRequest(`${ORIGIN}${path}`, { method: init.method ?? 'GET', ...(init.headers && { headers: init.headers }) });
    if (init.session) req.cookies.set('better-auth.session_token', 'x');
    return middleware(req);
  };
  const login = (res: Response) => (res.headers.get('location') ?? '').startsWith(`${ORIGIN}/login`);

  it('lets the page through without a session, marked not to be stored, indexed, framed or referred from', async () => {
    const res = await get(`/preview/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    // The two-factor gate, which reads the session, is not asked: no session is used here
    expect(gate.asked).toEqual([]);
  });

  it('does not read a session that is there either', async () => {
    expect((await get(`/preview/${TOKEN}`, { session: true })).status).toBe(200);
    expect(gate.asked).toEqual([]);
  });

  it.each([
    `/preview/${TOKEN}/../content`, `/preview/${TOKEN}/../../dashboard`, `/preview/${TOKEN}/%2e%2e/content`, `/preview/${TOKEN}/..%2Fcontent`, `/preview/${TOKEN}%2F..%2Fsettings`,
    `/preview/${TOKEN}/content`, `/preview/${TOKEN}/unlock/x`, '/preview', '/preview/short', `/previews/${TOKEN}`, `/preview/${TOKEN}/../../api/cms/pages/`, `/preview/x/../content`,
    `/preview/${TOKEN}/..;/content`, `/preview/${TOKEN}\\..\\content`, '/preview/return/x',
  ])('sends anything else to sign-in when there is no session: %s', async (path) => {
    const res = await get(path);
    expect(login(res) || res.status === 308, `${path} → ${res.status} ${res.headers.get('location')}`).toBe(true);
    if (res.status === 308) {
      // A trailing slash is taken off first; what it leads to is judged again
      const again = await middleware(new NextRequest(res.headers.get('location')!));
      expect(login(again)).toBe(true);
    }
    expect(res.headers.get('cache-control')).not.toBe('no-store');
  });

  it('still protects the content proxy and the dashboard', async () => {
    expect(login(await get('/api/cms/pages/'))).toBe(true);
    expect(login(await get('/dashboard'))).toBe(true);
    expect(login(await get('/content/pages'))).toBe(true);
  });

  const json = { 'content-type': 'application/json' };
  it('takes the four actions as JSON from this site only', async () => {
    for (const action of ['unlock', 'code', 'verify', 'feedback']) {
      expect((await get(`/preview/${TOKEN}/${action}`, { method: 'POST', headers: { ...json, origin: ORIGIN } })).status).toBe(200);
      // Another site, with or without a session cookie
      for (const session of [false, true]) {
        expect((await get(`/preview/${TOKEN}/${action}`, { method: 'POST', session, headers: { ...json, origin: 'https://evil.example' } })).status).toBe(403);
        expect((await get(`/preview/${TOKEN}/${action}`, { method: 'POST', session, headers: { ...json, 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
        expect((await get(`/preview/${TOKEN}/${action}`, { method: 'POST', session, headers: { ...json, 'sec-fetch-site': 'same-site' } })).status).toBe(403);
      }
      // What a form on another site can send: never JSON
      for (const type of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain', '']) {
        expect((await get(`/preview/${TOKEN}/${action}`, { method: 'POST', headers: { ...(type && { 'content-type': type }), origin: ORIGIN } })).status).toBe(415);
      }
      expect((await get(`/preview/${TOKEN}/${action}`)).status).toBe(405);
      for (const method of ['PUT', 'PATCH', 'DELETE']) expect((await get(`/preview/${TOKEN}/${action}`, { method, headers: { ...json, origin: ORIGIN } })).status).toBe(405);
    }
  });

  it('only reads at the page, the sign-in link and the way back', async () => {
    for (const path of [`/preview/${TOKEN}`, `/preview/${TOKEN}/sign-in`, '/preview/return']) {
      expect((await get(path)).status).toBe(200);
      expect((await get(path, { method: 'POST', headers: { ...json, origin: ORIGIN } })).status).toBe(405);
      expect((await get(path, { method: 'DELETE' })).status).toBe(405);
    }
  });

  it('marks its refusals like its answers, and never repeats the address in them', async () => {
    const res = await get(`/preview/${TOKEN}/feedback`, { method: 'POST', headers: { ...json, origin: 'https://evil.example' } });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).not.toContain(TOKEN);
  });
});

describe('allowPreviewRequest', () => {
  const request = (method: string, headers: Record<string, string>, origin = 'http://admin:3801') => ({ method, nextUrl: { origin }, headers: new Headers(headers) });
  const post = { token: TOKEN, action: 'feedback' as const };

  it('accepts the configured public address behind a proxy, and no other', () => {
    const env = { NEXT_PUBLIC_APP_URL: 'https://admin.example.test', BETTER_AUTH_URL: undefined, ADMIN_PUBLIC_URL: 'not a url' };
    expect(allowPreviewRequest(request('POST', { 'content-type': 'application/json', origin: 'https://admin.example.test' }), post, env)).toEqual({ ok: true });
    expect(allowPreviewRequest(request('POST', { 'content-type': 'application/json; charset=utf-8', origin: 'http://admin:3801' }), post, env)).toEqual({ ok: true });
    expect(allowPreviewRequest(request('POST', { 'content-type': 'application/json', origin: 'https://admin.example.test.evil.example' }), post, env)).toMatchObject({ ok: false, status: 403 });
    expect(allowPreviewRequest(request('POST', { 'content-type': 'application/json', origin: 'null' }), post, env)).toMatchObject({ ok: false, status: 403 });
    expect(allowPreviewRequest(request('POST', { 'content-type': 'application/jsonp', origin: 'https://admin.example.test' }), post, env)).toMatchObject({ ok: false, status: 415 });
  });
});

describe('previewPageHeaders', () => {
  it('loads pictures from this site and the media storage only, frames nothing and connects nowhere else', () => {
    const csp = previewPageHeaders({ NODE_ENV: 'production', AZURE_STORAGE_PUBLIC_URL: 'https://media.example.test/container', CMS_API_URL: 'http://api:3800' })['Content-Security-Policy']!;
    // The media storage with its folder; not the API, whatever it serves
    expect(csp).toContain("img-src 'self' data: https://media.example.test/container/;");
    expect(csp).not.toMatch(/img-src[^;]*https:(\s|;|$)/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain('unsafe-eval');
  });
});
