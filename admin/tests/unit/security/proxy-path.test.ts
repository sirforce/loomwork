/**
 * The proxies forward only plain path segments: Next decodes each catch-all segment, so `admin%2Fwebhooks` arrives
 * as one segment "admin/webhooks" that every role and visitor rule would miss. The role, the key and the upstream
 * URL must all come from the same validated segments.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { isSafeProxyPath, upstreamUrl, cmsNeedsWriteKey } from '../../../src/lib/proxy-path';

const getSession = vi.fn();
const checkPermission = vi.fn();
const isDemoVisitor = vi.fn();

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({ ...(await importOriginal() as object), checkPermission: (...a: unknown[]) => checkPermission(...a) }));
vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: (...a: unknown[]) => isDemoVisitor(...a),
}));
vi.mock('../../../src/lib/active-environment', () => ({
  getActiveEnvironmentApiKey: vi.fn(async (_s: string, _u: string, write: boolean) => ({
    apiKey: (write ? 'cms_write_' : 'cms_read_') + 'e'.repeat(32),
    tenantId: 't-1',
    environmentId: 'e-1',
  })),
}));
vi.mock('../../../src/lib/audit/record', () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock('../../../src/lib/db', () => ({ prisma: {} }));

import * as cms from '../../../src/app/api/cms/[...path]/route';
import * as forms from '../../../src/app/api/forms/[[...path]]/route';
import * as commerce from '../../../src/app/api/commerce/[[...path]]/route';
import { getActiveEnvironmentApiKey } from '../../../src/lib/active-environment';

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });
const get = (url: string) => new NextRequest(`http://localhost${url}`);

describe('isSafeProxyPath', () => {
  it('accepts plain segments, file names and ids', () => {
    expect(isSafeProxyPath(['admin', 'webhooks'])).toBe(true);
    expect(isSafeProxyPath(['seo', 'sitemaps', 'pages-1.xml'])).toBe(true);
    expect(isSafeProxyPath(['content', 'team_members', '42'])).toBe(true);
    expect(isSafeProxyPath([])).toBe(true);
  });

  it.each([
    ['an encoded slash', ['admin/webhooks']],
    ['a parent segment', ['x', '..', 'metrics']],
    ['a current-directory segment', ['.']],
    ['a dots-only segment', ['...']],
    ['a hidden file', ['.env']],
    ['a backslash', ['admin\\webhooks']],
    ['a percent sign (double encoding)', ['admin%2Fwebhooks']],
    ['an empty segment', ['pages', '']],
    ['a question mark', ['pages?preview=1']],
    ['a hash', ['pages#x']],
    ['a semicolon', ['pages;x']],
    ['whitespace', ['pages ']],
    ['a control character', ['pages\n']],
    ['a null byte', ['pages\u0000']],
    ['a colon', ['http:']],
    ['an at sign', ['user@host']],
    ['a unicode slash', ['admin\u2215webhooks']],
  ])('refuses %s', (_name, path) => {
    expect(isSafeProxyPath(path)).toBe(false);
  });

  it('accepts the any-type wildcard only where the caller allows it, and only as a whole segment', () => {
    expect(isSafeProxyPath(['pages', '*', 'home'])).toBe(false);
    expect(isSafeProxyPath(['pages', '*', 'home'], { wildcard: true })).toBe(true);
    expect(isSafeProxyPath(['pages', '*x', 'home'], { wildcard: true })).toBe(false);
  });
});

describe('upstreamUrl', () => {
  it('builds the URL under the prefix', () => {
    expect(upstreamUrl('http://api:3800', '/v2', ['pages', 'landing'], true)?.href).toBe('http://api:3800/v2/pages/landing/');
    expect(upstreamUrl('http://api:3800', '/v2/admin/forms', ['f1', 'export.csv'], false)?.href).toBe('http://api:3800/v2/admin/forms/f1/export.csv');
  });

  it('answers null for anything that is not exactly the validated path', () => {
    expect(upstreamUrl('http://api:3800', '/v2', ['x', '..', '..', 'metrics'], false)).toBeNull();
    expect(upstreamUrl('http://api:3800', '/v2', ['admin/webhooks'], true)).toBeNull();
    expect(upstreamUrl('http://api:3800', '/v2', ['\\\\evil.example'], false)).toBeNull();
  });
});

describe('cmsNeedsWriteKey', () => {
  it('writes and admin routes use the write key', () => {
    expect(cmsNeedsWriteKey('POST', ['pages'], new URLSearchParams())).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['admin', 'locales'], new URLSearchParams())).toBe(true);
  });

  it('reads use the read key', () => {
    expect(cmsNeedsWriteKey('GET', ['pages'], new URLSearchParams())).toBe(false);
    expect(cmsNeedsWriteKey('GET', ['seo', 'sitemap.xml'], new URLSearchParams('preview=1'))).toBe(false);
  });

  it('draft previews use the write key on content routes only', () => {
    expect(cmsNeedsWriteKey('GET', ['pages', 'landing', 'home'], new URLSearchParams('preview=1'))).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['posts', 'hello'], new URLSearchParams('preview=true'))).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['content', 'team', '3'], new URLSearchParams('preview=1'))).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['commerce', 'orders'], new URLSearchParams('preview=1'))).toBe(false);
    expect(cmsNeedsWriteKey('GET', ['forms', 'f1'], new URLSearchParams('preview=1'))).toBe(false);
  });
});

describe('cmsNeedsWriteKey: version history (spec 083)', () => {
  it('reads of an item\'s versions use the write key: they hold drafts, and the API refuses a read key', () => {
    const none = new URLSearchParams();
    expect(cmsNeedsWriteKey('GET', ['content', 'page', 'pg1', 'versions'], none)).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['content', 'post', 'p1', 'versions', '3'], none)).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['content', 'collection_item', 'i1', 'versions', 'compare'], new URLSearchParams('from=1&to=2'))).toBe(true);
    // Step 2: an item's schedule, and the environment's schedules
    expect(cmsNeedsWriteKey('GET', ['content', 'page', 'pg1', 'schedule'], none)).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['schedules'], new URLSearchParams('status=pending'))).toBe(true);
    expect(cmsNeedsWriteKey('GET', ['content', 'schedule'], none)).toBe(false);
    expect(cmsNeedsWriteKey('GET', ['content', 'schedules', '3'], none)).toBe(false);
    // A collection called "versions" is still read as a site reads it
    expect(cmsNeedsWriteKey('GET', ['content', 'versions'], none)).toBe(false);
    expect(cmsNeedsWriteKey('GET', ['content', 'versions', '3'], none)).toBe(false);
  });
});

describe('the proxies refuse unsafe paths before anything else happens', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'viewer@example.com' }, session: { id: 's-1' } });
    // A Viewer: allowed VIEWER, refused anything higher
    checkPermission.mockImplementation(async (_u: string, _t: string, _e: string, role: string) =>
      role === 'VIEWER' ? { allowed: true, role: 'VIEWER' } : { allowed: false, role: 'VIEWER', reason: `Requires ${role} role or higher` }
    );
    isDemoVisitor.mockResolvedValue(false);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(getActiveEnvironmentApiKey).mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  // What Next's matcher hands the route for /api/cms/admin%2Fwebhooks/?preview=1 and friends
  it.each([
    ['admin%2Fwebhooks', ['admin/webhooks']],
    ['admin%2Faudit', ['admin/audit']],
    ['admin%2Fbackups', ['admin/backups']],
    ['x%2F..%2F..%2Fmetrics', ['x/../../metrics']],
    ['..', ['..', 'metrics']],
    ['admin%5Cwebhooks', ['admin\\webhooks']],
    ['%252F', ['admin%2Fwebhooks']],
  ])('content proxy: %s is refused with 400 and nothing is fetched', async (raw, path) => {
    const res = await cms.GET(get(`/api/cms/${raw}/?preview=1`), ctx(path));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    // No key is even looked up for a path that will not be sent
    expect(getActiveEnvironmentApiKey).not.toHaveBeenCalled();
  });

  it('content proxy: a Viewer is refused admin areas on the plain path too', async () => {
    const res = await cms.GET(get('/api/cms/admin/webhooks/?preview=1'), ctx(['admin', 'webhooks']));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('content proxy: never reaches the internal provisioning routes', async () => {
    const res = await cms.GET(get('/api/cms/internal/organizations/x/tokens/'), ctx(['internal', 'organizations', 'x', 'tokens']));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('content proxy: preview does not select the write key outside content routes', async () => {
    await cms.GET(get('/api/cms/seo/sitemap.xml?preview=1'), ctx(['seo', 'sitemap.xml']));
    expect(vi.mocked(getActiveEnvironmentApiKey).mock.lastCall?.[2]).toBe(false);
    await cms.GET(get('/api/cms/pages/landing/home/?preview=1'), ctx(['pages', 'landing', 'home']));
    expect(vi.mocked(getActiveEnvironmentApiKey).mock.lastCall?.[2]).toBe(true);
  });

  it('content proxy: sends the key as a Bearer header, never in the URL, and drops a caller-supplied auth_token', async () => {
    await cms.GET(get('/api/cms/posts/?auth_token=cms_write_' + 'a'.repeat(32)), ctx(['posts']));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(new URL(url as string).searchParams.has('auth_token')).toBe(false);
    expect(new Headers((init as RequestInit).headers).get('authorization')).toBe('Bearer cms_read_' + 'e'.repeat(32));
  });

  it('content proxy: the any-type wildcard still works for pages', async () => {
    const res = await cms.GET(get('/api/cms/pages/*/home/?preview=1'), ctx(['pages', '*', 'home']));
    expect(res.status).toBe(200);
    expect(new URL(fetchMock.mock.calls[0]![0] as string).pathname).toBe('/v2/pages/*/home/');
  });

  it('content proxy: responses can not be sniffed or run as a page on the Admin origin', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<script>alert(1)</script>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const res = await cms.GET(get('/api/cms/posts/'), ctx(['posts']));
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('forms and commerce proxies refuse the same shapes', async () => {
    for (const path of [['f1/submissions'], ['..', 'webhooks'], ['f1\\x'], ['.']]) {
      expect((await forms.GET(get('/api/forms/x'), ctx(path))).status).toBe(400);
      expect((await commerce.GET(get('/api/commerce/x'), ctx(path))).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
