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
