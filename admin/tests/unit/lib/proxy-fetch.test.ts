/**
 * Every Admin UI request to the proxies names the environment the page shows (X-Loomwork-Environment), so a tab
 * left open on one tenant can never write into the environment another tab switched the session to.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ENVIRONMENT_HEADER,
  ENVIRONMENT_CHANGED,
  ENVIRONMENT_CHANGED_EVENT,
  proxyFetch,
  setDisplayedEnvironment,
  getDisplayedEnvironment,
  withEnvironment,
  type EnvironmentChangedDetail,
} from '../../../src/lib/proxy-fetch';

describe('withEnvironment', () => {
  afterEach(() => setDisplayedEnvironment(null));

  it('leaves the request alone while no environment is displayed', () => {
    const init = { method: 'GET', headers: { 'Content-Type': 'application/json' } };
    expect(withEnvironment(init)).toBe(init);
    expect(withEnvironment(undefined)).toBeUndefined();
  });

  it('adds the displayed environment to plain header objects, keeping the others', () => {
    setDisplayedEnvironment('env-a');
    const out = withEnvironment({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(out).toEqual({
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'application/json', [ENVIRONMENT_HEADER]: 'env-a' },
    });
  });

  it('adds it to Headers instances and header arrays, and to requests without options', () => {
    setDisplayedEnvironment('env-a');
    const fromHeaders = new Headers(withEnvironment({ headers: new Headers({ Accept: 'text/csv' }) })!.headers);
    expect(fromHeaders.get(ENVIRONMENT_HEADER)).toBe('env-a');
    expect(fromHeaders.get('accept')).toBe('text/csv');
    const fromArray = new Headers(withEnvironment({ headers: [['Accept', 'text/csv']] })!.headers);
    expect(fromArray.get(ENVIRONMENT_HEADER)).toBe('env-a');
    expect(new Headers(withEnvironment(undefined)!.headers).get(ENVIRONMENT_HEADER)).toBe('env-a');
  });

  it('never lets a caller override the environment', () => {
    setDisplayedEnvironment('env-a');
    const out = withEnvironment({ headers: { [ENVIRONMENT_HEADER]: 'env-b' } });
    expect(new Headers(out!.headers).get(ENVIRONMENT_HEADER)).toBe('env-a');
  });

  it('remembers the displayed environment', () => {
    setDisplayedEnvironment('env-a');
    expect(getDisplayedEnvironment()).toBe('env-a');
    setDisplayedEnvironment(null);
    expect(getDisplayedEnvironment()).toBeNull();
  });
});

describe('proxyFetch', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setDisplayedEnvironment(null);
  });

  it('sends the displayed environment with every request', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    setDisplayedEnvironment('env-a');
    await proxyFetch('/api/cms/pages/', { method: 'PATCH', headers: { 'Content-Type': 'application/json' } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/cms/pages/');
    expect(new Headers((init as RequestInit).headers).get(ENVIRONMENT_HEADER)).toBe('env-a');
  });

  it('passes the arguments through untouched while no environment is displayed', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await proxyFetch('/api/cms/pages/');
    expect(fetchMock).toHaveBeenCalledWith('/api/cms/pages/');
  });

  it('announces a refused request so the page can tell the person, and still returns the response', async () => {
    const body = {
      error: 'You switched to Volta / Production in another tab. Reload to continue.',
      code: ENVIRONMENT_CHANGED,
      active: { tenant: { id: 't-v', name: 'Volta' }, environment: { id: 'env-v', name: 'Production' } },
    };
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 409, headers: { 'Content-Type': 'application/json' } }));
    const seen: EnvironmentChangedDetail[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent<EnvironmentChangedDetail>).detail);
    window.addEventListener(ENVIRONMENT_CHANGED_EVENT, listener);
    setDisplayedEnvironment('env-a');

    const res = await proxyFetch('/api/commerce/settings', { method: 'PUT', body: '{}' });

    window.removeEventListener(ENVIRONMENT_CHANGED_EVENT, listener);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe(ENVIRONMENT_CHANGED);
    expect(seen).toEqual([{ active: body.active, message: body.error }]);
  });

  it('does not announce other conflicts', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: 'SLUG_TAKEN' }), { status: 409 }));
    const listener = vi.fn();
    window.addEventListener(ENVIRONMENT_CHANGED_EVENT, listener);
    await proxyFetch('/api/cms/pages/', { method: 'POST' });
    window.removeEventListener(ENVIRONMENT_CHANGED_EVENT, listener);
    expect(listener).not.toHaveBeenCalled();
  });
});
