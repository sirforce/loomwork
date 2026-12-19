import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The content proxy enforces the role table itself (the write key it uses is Admin to the API). These tests run the
 * route with a member of a given role and check what reaches the API.
 */
const ORDER = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];
const userRole = vi.hoisted(() => ({ current: 'EDITOR' }));
// What the two-factor rule says of the session (null: it may go in). Asked by the proxy only for the one path
// that does not pass the middleware.
const gate = vi.hoisted(() => ({ refusal: null as null | { action: string; reason: string; url: string }, asked: [] as string[] }));
vi.mock('../../../src/lib/two-factor/gate', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  gateRequest: vi.fn(async (input: { pathname: string }) => (gate.asked.push(input.pathname), gate.refusal)),
}));

vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async () => false),
}));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({
  ...(await importOriginal() as object),
  checkPermission: vi.fn(async (_u: string, _t: string, _e: string, required: string) => {
    const allowed = ORDER.indexOf(userRole.current) >= ORDER.indexOf(required);
    return { allowed, role: userRole.current, reason: allowed ? undefined : `Requires ${required} role or higher` };
  }),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'user-1', email: 'ed@example.com' }, session: { id: 's-1' } })) } },
}));
vi.mock('../../../src/lib/db', () => ({
  prisma: { session: { findFirst: vi.fn(async () => ({ activeTenantId: 't-1', activeEnvironmentId: 'e-1' })) } },
}));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_' + 'e'.repeat(32) : 'cms_read_' + 'e'.repeat(32))),
}));
vi.mock('../../../src/lib/active-environment', () => ({
  getActiveEnvironmentApiKey: vi.fn(async (_s: string | undefined, _u: string, write: boolean = false) => ({
    apiKey: (write ? 'cms_write_' : 'cms_read_') + 'e'.repeat(32),
    tenantId: 't-1',
    environmentId: 'e-1',
  })),
}));


import { GET, POST, PUT, PATCH, DELETE } from '../../../src/app/api/cms/[...path]/route';

const params = (path: string[]) => ({ params: Promise.resolve({ path }) });
const json = (method: string, url: string, body: unknown) =>
  new NextRequest(`http://localhost:3801${url}`, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' } });

const stored = {
  name: 'Ember',
  base_url: 'https://ember.example',
  theme: { colors: { primary: '#aa3300' } },
  banners: [{ id: 'b1', message: 'Closed Monday' }],
};

describe('CMS proxy: roles', () => {
  const fetchMock = vi.fn();
  const forwarded = () => fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${new URL(url).pathname}`);

  beforeEach(() => {
    userRole.current = 'EDITOR';
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const body = (init?.method ?? 'GET') === 'GET' && new URL(url).pathname === '/v2/admin/seo/site/' ? { data: stored } : { data: {} };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('refuses Editors changes to content types and collection schemas', async () => {
    for (const [handler, method, path] of [
      [POST, 'POST', ['admin', 'page-types']],
      [PATCH, 'PATCH', ['admin', 'page-types', 'pt1']],
      [DELETE, 'DELETE', ['admin', 'collections', 'c1']],
    ] as const) {
      const res = await handler(json(method, `/api/cms/${path.join('/')}`, { name: 'x' }), params([...path]));
      expect(res.status).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses Editors forms deletion and commerce settings through the content proxy', async () => {
    expect((await DELETE(new NextRequest('http://localhost:3801/api/cms/admin/forms/f1/', { method: 'DELETE', headers: { 'x-loomwork-environment': 'e-1' } }), params(['admin', 'forms', 'f1']))).status).toBe(404);
    expect((await PATCH(json('PATCH', '/api/cms/admin/commerce/providers/stripe/', { mode: 'live' }), params(['admin', 'commerce', 'providers', 'stripe']))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not a second way to a form: forms go through their own proxy, which hides step credentials', async () => {
    for (const role of ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER']) {
      userRole.current = role;
      for (const [handler, method, path] of [
        [GET, 'GET', ['admin', 'forms']],
        [GET, 'GET', ['admin', 'forms', 'f1']],
        [GET, 'GET', ['admin', 'forms', 'f1', 'export-form']],
        [PATCH, 'PATCH', ['admin', 'forms', 'f1']],
        [POST, 'POST', ['admin', 'forms', 'f1', 'pipeline', 'test']],
      ] as const) {
        const req = method === 'GET' ? new NextRequest(`http://localhost:3801/api/cms/${path.join('/')}/`, { headers: { 'x-loomwork-environment': 'e-1' } }) : json(method, `/api/cms/${path.join('/')}/`, {});
        const res = await handler(req, params([...path]));
        expect([role, method, path.join('/'), res.status]).toEqual([role, method, path.join('/'), 404]);
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('visitor access (spec 073): Editors restrict content, Viewers do not; only Admins reach the signing secret', async () => {
    const access = { access: { mode: 'restricted', tags: ['members'] } };
    for (const [role, expected] of [['VIEWER', 403], ['EDITOR', 200], ['ADMIN', 200], ['OWNER', 200]] as const) {
      userRole.current = role;
      expect([role, (await PATCH(json('PATCH', '/api/cms/pages/guide/pricing/', access), params(['pages', 'guide', 'pricing']))).status]).toEqual([role, expected]);
      expect([role, (await PATCH(json('PATCH', '/api/cms/posts/news/', access), params(['posts', 'news']))).status]).toEqual([role, expected]);
      expect([role, (await PATCH(json('PATCH', '/api/cms/content/faq/3/', access), params(['content', 'faq', '3']))).status]).toEqual([role, expected]);
    }
    fetchMock.mockClear();
    for (const [role, expected] of [['VIEWER', 403], ['EDITOR', 403], ['ADMIN', 200], ['OWNER', 200]] as const) {
      userRole.current = role;
      const get = () => GET(new NextRequest('http://localhost:3801/api/cms/admin/visitor-access/', { headers: { 'x-loomwork-environment': 'e-1' } }), params(['admin', 'visitor-access']));
      expect([role, 'GET', (await get()).status]).toEqual([role, 'GET', expected]);
      expect([role, 'POST', (await POST(json('POST', '/api/cms/admin/visitor-access/secret/', {}), params(['admin', 'visitor-access', 'secret']))).status]).toEqual([role, 'POST', expected]);
      expect([role, 'rotate', (await POST(json('POST', '/api/cms/admin/visitor-access/secret/rotate/', { grace_hours: 1 }), params(['admin', 'visitor-access', 'secret', 'rotate']))).status]).toEqual([role, 'rotate', expected]);
      expect([role, 'DELETE', (await DELETE(new NextRequest('http://localhost:3801/api/cms/admin/visitor-access/secret/', { method: 'DELETE', headers: { 'x-loomwork-environment': 'e-1' } }), params(['admin', 'visitor-access', 'secret']))).status]).toEqual([role, 'DELETE', expected]);
    }
    // Only the Admin's and the Owner's requests reached the API, with the write key
    expect(fetchMock).toHaveBeenCalledTimes(8);
    for (const [, init] of fetchMock.mock.calls) expect(new Headers((init as RequestInit).headers).get('authorization')).toBe('Bearer cms_write_' + 'e'.repeat(32));
  });

  it('imports (spec 074) are an Admin\'s: the report can hold drafts and private posts of the old site', async () => {
    const xml = () => new NextRequest('http://localhost:3801/api/cms/admin/imports/blog/?filename=export.xml', { method: 'POST', body: '<rss/>', headers: { 'content-type': 'application/xml', 'x-loomwork-environment': 'e-1' } });
    const get = (path: string[]) => GET(new NextRequest(`http://localhost:3801/api/cms/${path.join('/')}/`, { headers: { 'x-loomwork-environment': 'e-1' } }), params(path));
    for (const [role, expected] of [['VIEWER', 403], ['EDITOR', 403], ['ADMIN', 200], ['OWNER', 200]] as const) {
      userRole.current = role;
      expect([role, 'upload', (await POST(xml(), params(['admin', 'imports', 'blog']))).status]).toEqual([role, 'upload', expected]);
      expect([role, 'list', (await get(['admin', 'imports'])).status]).toEqual([role, 'list', expected]);
      expect([role, 'report', (await get(['admin', 'imports', 'i1'])).status]).toEqual([role, 'report', expected]);
      expect([role, 'items', (await get(['admin', 'imports', 'i1', 'items'])).status]).toEqual([role, 'items', expected]);
      expect([role, 'start', (await POST(json('POST', '/api/cms/admin/imports/i1/start/', {}), params(['admin', 'imports', 'i1', 'start']))).status]).toEqual([role, 'start', expected]);
      expect([role, 'cancel', (await POST(json('POST', '/api/cms/admin/imports/i1/cancel/', {}), params(['admin', 'imports', 'i1', 'cancel']))).status]).toEqual([role, 'cancel', expected]);
    }
    // The file goes on as it came, as a stream (it is never read whole here), and that it is XML
    const upload = fetchMock.mock.calls.find(([url, init]) => new URL(url).pathname === '/v2/admin/imports/blog/' && (init as RequestInit).method === 'POST')!;
    expect(new URL(upload[0]).searchParams.get('filename')).toBe('export.xml');
    expect(new Headers((upload[1] as RequestInit).headers).get('content-type')).toBe('application/xml');
    expect((upload[1] as RequestInit & { duplex?: string }).duplex).toBe('half');
    expect(await new Response((upload[1] as RequestInit).body).text()).toBe('<rss/>');
    // Other requests are still read and sent as bytes
    const start = fetchMock.mock.calls.find(([url]) => new URL(url).pathname === '/v2/admin/imports/i1/start/')!;
    expect((start[1] as RequestInit & { duplex?: string }).duplex).toBeUndefined();
  });

  it('the export upload skips the middleware, so the proxy asks its questions itself: same origin, two-factor', async () => {
    userRole.current = 'ADMIN';
    const from = (headers: Record<string, string>) => new NextRequest('http://localhost:3801/api/cms/admin/imports/blog/', { method: 'POST', body: '<rss/>', headers: { 'content-type': 'application/xml', 'x-loomwork-environment': 'e-1', ...headers } });
    // Another site's page posting a file with the Admin's cookies
    expect((await POST(from({ origin: 'https://evil.example' }), params(['admin', 'imports', 'blog']))).status).toBe(403);
    expect((await POST(from({ 'sec-fetch-site': 'cross-site' }), params(['admin', 'imports', 'blog']))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await POST(from({ origin: 'http://localhost:3801' }), params(['admin', 'imports', 'blog']))).status).toBe(200);
    // A session that owes its second factor is refused here as the middleware would refuse it
    gate.refusal = { action: 'verify', reason: 'Enter your code to continue', url: '/two-factor' };
    fetchMock.mockClear();
    expect((await POST(from({ origin: 'http://localhost:3801' }), params(['admin', 'imports', 'blog']))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    gate.refusal = null;
    // Only that path: every other request has been through the middleware, and is not asked twice
    gate.asked.length = 0;
    await POST(json('POST', '/api/cms/admin/imports/i1/start/', {}), params(['admin', 'imports', 'i1', 'start']));
    await GET(new NextRequest('http://localhost:3801/api/cms/admin/imports/', { headers: { 'x-loomwork-environment': 'e-1' } }), params(['admin', 'imports']));
    expect(gate.asked).toEqual([]);
    await GET(new NextRequest('http://localhost:3801/api/cms/admin/imports/blog/', { headers: { 'x-loomwork-environment': 'e-1' } }), params(['admin', 'imports', 'blog']));
    expect(gate.asked).toEqual(['/api/cms/admin/imports/blog/']);
  });

  it('never passes on visitor claims from a browser: the Admin UI reads as an editor, not as a site visitor', async () => {
    userRole.current = 'VIEWER';
    const req = new NextRequest('http://localhost:3801/api/cms/pages/guide/', { headers: { 'x-loomwork-environment': 'e-1', 'x-loomwork-visitor-claims': 'aaa.bbb.ccc' } });
    expect((await GET(req, params(['pages', 'guide']))).status).toBe(200);
    const sent = new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);
    expect(sent.get('x-loomwork-visitor-claims')).toBeNull();
  });

  it('lets Editors read schemas and edit content', async () => {
    expect((await GET(new NextRequest('http://localhost:3801/api/cms/admin/page-types/'), params(['admin', 'page-types']))).status).toBe(200);
    expect((await POST(json('POST', '/api/cms/pages/', { name: 'x' }), params(['pages']))).status).toBe(200);
    expect(forwarded()).toEqual(['GET /v2/admin/page-types/', 'POST /v2/pages/']);
  });

  it('lets Editors save banners: compares with the stored settings, then forwards the body unchanged', async () => {
    const next = { ...stored, banners: [] };
    const res = await PUT(json('PUT', '/api/cms/admin/seo/site/', next), params(['admin', 'seo', 'site']));
    expect(res.status).toBe(200);
    expect(forwarded()).toEqual(['GET /v2/admin/seo/site/', 'PUT /v2/admin/seo/site/']);
    const put = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(new TextDecoder().decode(put.body as ArrayBuffer))).toEqual(next);
  });

  it('refuses Editors a site settings save that changes the theme or SEO settings', async () => {
    for (const next of [{ ...stored, theme: { colors: { primary: '#000' } } }, { ...stored, base_url: 'https://x.example' }]) {
      const res = await PUT(json('PUT', '/api/cms/admin/seo/site/', next), params(['admin', 'seo', 'site']));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toMatch(/admin/i);
    }
    expect(forwarded()).toEqual(['GET /v2/admin/seo/site/', 'GET /v2/admin/seo/site/']);
  });

  it('refuses Viewers any site settings save, without reading the stored settings', async () => {
    userRole.current = 'VIEWER';
    const res = await PUT(json('PUT', '/api/cms/admin/seo/site/', { ...stored, banners: [] }), params(['admin', 'seo', 'site']));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets Admins save any site setting without the comparison', async () => {
    userRole.current = 'ADMIN';
    const res = await PUT(json('PUT', '/api/cms/admin/seo/site/', { ...stored, theme: {} }), params(['admin', 'seo', 'site']));
    expect(res.status).toBe(200);
    expect(forwarded()).toEqual(['PUT /v2/admin/seo/site/']);
  });
});
