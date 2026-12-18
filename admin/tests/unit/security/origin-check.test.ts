import { describe, it, expect } from 'vitest';
import { allowMutatingApiRequest } from '../../../src/lib/origin-check';

const req = (init: { method?: string; path?: string; origin?: string | null; fetchSite?: string | null; type?: string | null }) => {
  const headers = new Headers();
  if (init.origin) headers.set('origin', init.origin);
  if (init.fetchSite) headers.set('sec-fetch-site', init.fetchSite);
  if (init.type) headers.set('content-type', init.type);
  return {
    method: init.method ?? 'POST',
    nextUrl: { origin: 'https://admin.example.com', pathname: init.path ?? '/api/session/tenant' },
    headers,
  };
};

describe('allowMutatingApiRequest', () => {
  it('allows same-origin JSON', () => {
    expect(allowMutatingApiRequest(req({ origin: 'https://admin.example.com', type: 'application/json' }))).toEqual({ ok: true });
  });

  it('refuses a cross-origin Origin', () => {
    expect(allowMutatingApiRequest(req({ origin: 'https://evil.example', type: 'application/json' }))).toMatchObject({
      ok: false,
      status: 403,
    });
  });

  it('leaves BetterAuth alone', () => {
    expect(allowMutatingApiRequest(req({ path: '/api/auth/sign-in/email', origin: 'https://evil.example' }))).toEqual({ ok: true });
  });

  it('refuses text/plain bodies', () => {
    expect(allowMutatingApiRequest(req({ origin: 'https://admin.example.com', type: 'text/plain' }))).toMatchObject({
      ok: false,
      status: 415,
    });
  });

  it('allows GET without checks', () => {
    expect(allowMutatingApiRequest(req({ method: 'GET', origin: 'https://evil.example' }))).toEqual({ ok: true });
  });
});

describe('allowMutatingApiRequest behind a proxy', () => {
  // Behind a TLS-terminating proxy the server sees its internal address (http://0.0.0.0:8080), not the public one
  const proxied = (origin: string, extra: Record<string, string> = {}) => {
    const headers = new Headers({ origin, 'content-type': 'application/json', ...extra });
    return { method: 'POST', nextUrl: { origin: 'http://0.0.0.0:8080', pathname: '/api/cms/admin/forms/' }, headers };
  };
  const env = { NEXT_PUBLIC_APP_URL: 'https://cms.example.com' };

  it('allows the configured public origin', () => {
    expect(allowMutatingApiRequest(proxied('https://cms.example.com'), env)).toEqual({ ok: true });
    expect(allowMutatingApiRequest(proxied('https://cms.example.com'), { BETTER_AUTH_URL: 'https://cms.example.com/' })).toEqual({ ok: true });
    expect(allowMutatingApiRequest(proxied('https://cms.example.com'), { ADMIN_PUBLIC_URL: 'https://cms.example.com' })).toEqual({ ok: true });
  });

  it('still refuses other origins, sibling subdomains included', () => {
    expect(allowMutatingApiRequest(proxied('https://evil.example'), env)).toMatchObject({ ok: false, status: 403 });
    expect(allowMutatingApiRequest(proxied('https://coffee.example.com'), env)).toMatchObject({ ok: false, status: 403 });
    expect(allowMutatingApiRequest(proxied('http://cms.example.com'), env)).toMatchObject({ ok: false, status: 403 });
  });

  it('does not trust forwarded headers a caller could send', () => {
    const r = proxied('https://evil.example', { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', host: 'evil.example' });
    expect(allowMutatingApiRequest(r, env)).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses when no public origin is configured and the origins differ', () => {
    expect(allowMutatingApiRequest(proxied('https://cms.example.com'), {})).toMatchObject({ ok: false, status: 403 });
  });
});
