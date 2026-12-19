import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * The content proxy enforces the role table itself (the write key it uses is Admin to the API). These tests run the
 * route with a member of a given role and check what reaches the API.
 */
const ORDER = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];
const userRole = vi.hoisted(() => ({ current: 'EDITOR' }));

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
