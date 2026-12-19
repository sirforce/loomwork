import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSession = vi.fn();
const checkPermission = vi.fn();

vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async () => false),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({ ...(await importOriginal() as object), checkPermission: (...a: unknown[]) => checkPermission(...a) }));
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


import { GET, POST, PATCH, DELETE } from '../../../src/app/api/forms/[[...path]]/route';
import { requiredRole } from '../../../src/lib/forms/proxy-rules';

const ctx = (path?: string[]) => ({ params: Promise.resolve(path ? { path } : {}) });

describe('forms proxy route', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'editor@example.com' }, session: { id: 's-1' } });
    checkPermission.mockResolvedValue({ allowed: true, role: 'EDITOR' });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('rejects anonymous requests', async () => {
    getSession.mockResolvedValue(null);
    const res = await GET(new NextRequest('http://localhost/api/forms'), ctx());
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards to /v2/admin/forms/ with the write key, the actor and a trailing slash', async () => {
    await GET(new NextRequest('http://localhost/api/forms/f1/submissions?status=new'), ctx(['f1', 'submissions']));
    const [url, init] = fetchMock.mock.calls[0]!;
    const u = new URL(url);
    expect(u.pathname).toBe('/v2/admin/forms/f1/submissions/');
    expect(u.searchParams.get('status')).toBe('new');
    const h = new Headers((init as RequestInit).headers);
    expect(h.get('authorization')).toMatch(/^Bearer cms_write_/);
    expect(h.get('x-loomwork-actor')).toBe('editor@example.com');
    expect(h.get('x-environment-id')).toBe('e-1');
  });

  describe('step credentials and people below Admin', () => {
    const form = {
      data: {
        id: 'f1',
        settings: { pipeline: { steps: [{ id: 'crm', type: 'webhook', config: { url: 'https://crm.example/in?api_key=KEY-IN-URL', secret: 'whsec_REAL', include: ['answers'] } }] } },
      },
    };
    const answer = (status = 200, body: unknown = form) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
    const env = { 'x-loomwork-environment': 'e-1', 'content-type': 'application/json' };
    const calls: Array<[string, () => Promise<Response>]> = [
      ['read', () => GET(new NextRequest('http://localhost/api/forms/f1'), ctx(['f1']))],
      ['save', () => PATCH(new NextRequest('http://localhost/api/forms/f1', { method: 'PATCH', headers: env, body: '{"name":"Same"}' }), ctx(['f1']))],
      ['create', () => POST(new NextRequest('http://localhost/api/forms', { method: 'POST', headers: env, body: '{"key":"k","name":"K"}' }), ctx())],
      ['publish', () => POST(new NextRequest('http://localhost/api/forms/f1/publish', { method: 'POST', headers: env }), ctx(['f1', 'publish']))],
      ['duplicate', () => POST(new NextRequest('http://localhost/api/forms/f1/duplicate', { method: 'POST', headers: env }), ctx(['f1', 'duplicate']))],
      ['dry run', () => POST(new NextRequest('http://localhost/api/forms/f1/pipeline/test', { method: 'POST', headers: env, body: '{"answers":{}}' }), ctx(['f1', 'pipeline', 'test']))],
    ];

    it.each(calls)('an Editor never gets a credential back: %s', async (_what, call) => {
      answer();
      const res = await call();
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(text).not.toMatch(/whsec_REAL|KEY-IN-URL/);
      expect(JSON.parse(text).data.settings.pipeline.steps[0].config).toMatchObject({ secret: '[redacted]', include: ['answers'] });
    });

    it('nor from an error that quotes what was stored', async () => {
      answer(422, { status: 422, message: 'Validation failed', details: { current: form.data.settings } });
      const res = await calls[1]![1]();
      expect(res.status).toBe(422);
      expect(await res.text()).not.toMatch(/whsec_REAL|KEY-IN-URL/);
    });

    it.each(calls)('an Admin gets the form as it is: %s', async (_what, call) => {
      checkPermission.mockResolvedValue({ allowed: true, role: 'ADMIN' });
      answer();
      expect(await (await call()).text()).toContain('whsec_REAL');
    });
  });

  it('lists forms at the root path', async () => {
    await GET(new NextRequest('http://localhost/api/forms'), ctx());
    expect(new URL(fetchMock.mock.calls[0]![0]).pathname).toBe('/v2/admin/forms/');
  });

  it('checks the role for the active environment: viewers read, editors write', async () => {
    await GET(new NextRequest('http://localhost/api/forms/f1'), ctx(['f1']));
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'VIEWER');

    checkPermission.mockResolvedValue({ allowed: false, role: 'VIEWER', reason: 'Requires EDITOR role or higher' });
    const res = await PATCH(
      new NextRequest('http://localhost/api/forms/f1', { method: 'PATCH', body: '{"name":"x"}', headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' } }),
      ctx(['f1'])
    );
    expect(res.status).toBe(403);
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'EDITOR');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requires an admin to delete a form', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await DELETE(new NextRequest('http://localhost/api/forms/f1', { method: 'DELETE', headers: { 'x-loomwork-environment': 'e-1' } }), ctx(['f1']));
    expect(res.status).toBe(204);
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'ADMIN');
  });

  it('forwards JSON bodies', async () => {
    await POST(
      new NextRequest('http://localhost/api/forms/submissions/s1/review', { method: 'POST', body: '{"decision":"approve"}', headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' } }),
      ctx(['submissions', 's1', 'review'])
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(new URL(url).pathname).toBe('/v2/admin/forms/submissions/s1/review/');
    expect(new TextDecoder().decode((init as RequestInit).body as ArrayBuffer)).toBe('{"decision":"approve"}');
  });

  it('passes exports through as files without a trailing slash', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('a,b\n1,2\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="contact.csv"' } })
    );
    const res = await GET(new NextRequest('http://localhost/api/forms/f1/export.csv?status=new'), ctx(['f1', 'export.csv']));
    expect(new URL(fetchMock.mock.calls[0]![0]).pathname).toBe('/v2/admin/forms/f1/export.csv');
    expect(res.headers.get('content-type')).toBe('text/csv');
    expect(res.headers.get('content-disposition')).toContain('contact.csv');
    expect(await res.text()).toBe('a,b\n1,2\n');
  });

  it('refuses path traversal', async () => {
    const res = await GET(new NextRequest('http://localhost/api/forms/x'), ctx(['..', 'webhooks']));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps methods to roles', () => {
    expect(requiredRole('GET', ['f1', 'report'])).toBe('VIEWER');
    expect(requiredRole('POST', [])).toBe('EDITOR');
    expect(requiredRole('DELETE', ['f1'])).toBe('ADMIN');
  });
});
