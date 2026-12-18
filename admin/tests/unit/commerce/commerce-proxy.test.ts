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


import { GET, POST, PATCH } from '../../../src/app/api/commerce/[[...path]]/route';
import { requiredCommerceRole } from '../../../src/lib/commerce/proxy-rules';

const ctx = (path?: string[]) => ({ params: Promise.resolve(path ? { path } : {}) });
const jsonReq = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' } });

describe('commerce proxy route', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'owner@example.com' }, session: { id: 's-1' } });
    checkPermission.mockReset();
    checkPermission.mockResolvedValue({ allowed: true, role: 'ADMIN' });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('rejects anonymous requests', async () => {
    getSession.mockResolvedValue(null);
    const res = await GET(new NextRequest('http://localhost/api/commerce/orders'), ctx(['orders']));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards to /v2/admin/commerce/ with the write key, the actor and a trailing slash', async () => {
    await GET(new NextRequest('http://localhost/api/commerce/orders?status=paid&auth_token=nope'), ctx(['orders']));
    const [url, init] = fetchMock.mock.calls[0]!;
    const u = new URL(url);
    expect(u.pathname).toBe('/v2/admin/commerce/orders/');
    expect(u.searchParams.get('status')).toBe('paid');
    expect(u.searchParams.has('auth_token')).toBe(false);
    const h = new Headers((init as RequestInit).headers);
    expect(h.get('authorization')).toMatch(/^Bearer cms_write_/);
    expect(h.get('x-loomwork-actor')).toBe('owner@example.com');
    expect(h.get('x-environment-id')).toBe('e-1');
  });

  it('lets viewers read orders and editors update fulfilment', async () => {
    await GET(new NextRequest('http://localhost/api/commerce/orders/o1'), ctx(['orders', 'o1']));
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'VIEWER');
    await PATCH(jsonReq('http://localhost/api/commerce/orders/o1', 'PATCH', { fulfillment_status: 'fulfilled' }), ctx(['orders', 'o1']));
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'EDITOR');
    expect(new TextDecoder().decode((fetchMock.mock.calls[1]![1] as RequestInit).body as ArrayBuffer)).toBe('{"fulfillment_status":"fulfilled"}');
  });

  it('requires an admin for settings, credentials, connection tests and the catalog install', async () => {
    checkPermission.mockResolvedValue({ allowed: false, role: 'EDITOR', reason: 'Requires ADMIN role or higher' });
    const res = await PATCH(jsonReq('http://localhost/api/commerce/providers/stripe', 'PATCH', { credentials: { secret_key: 'sk_test_1' } }), ctx(['providers', 'stripe']));
    expect(res.status).toBe(403);
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'ADMIN');
    expect(fetchMock).not.toHaveBeenCalled();

    await GET(new NextRequest('http://localhost/api/commerce/settings'), ctx(['settings']));
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'ADMIN');
    await POST(jsonReq('http://localhost/api/commerce/catalog/install', 'POST', {}), ctx(['catalog', 'install']));
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'ADMIN');
  });

  it('never logs or echoes credential bodies on failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const res = await PATCH(jsonReq('http://localhost/api/commerce/providers/stripe', 'PATCH', { credentials: { secret_key: 'sk_test_SECRET' } }), ctx(['providers', 'stripe']));
    expect(res.status).toBe(502);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('sk_test_SECRET');
    expect(await res.text()).not.toContain('sk_test_SECRET');
    spy.mockRestore();
  });

  it('passes the CSV export through as a file without a trailing slash', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('id,total\n1,4100\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="orders.csv"' } })
    );
    const res = await GET(new NextRequest('http://localhost/api/commerce/orders/export.csv?status=paid'), ctx(['orders', 'export.csv']));
    expect(new URL(fetchMock.mock.calls[0]![0]).pathname).toBe('/v2/admin/commerce/orders/export.csv');
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'VIEWER');
    expect(res.headers.get('content-type')).toBe('text/csv');
    expect(res.headers.get('content-disposition')).toContain('orders.csv');
  });

  it('refuses path traversal and the root path', async () => {
    expect((await GET(new NextRequest('http://localhost/api/commerce/x'), ctx(['..', 'webhooks']))).status).toBe(400);
    expect((await GET(new NextRequest('http://localhost/api/commerce'), ctx())).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps paths and methods to roles', () => {
    expect(requiredCommerceRole('GET', ['orders'])).toBe('VIEWER');
    expect(requiredCommerceRole('GET', ['orders', 'export.csv'])).toBe('VIEWER');
    expect(requiredCommerceRole('PATCH', ['orders', 'o1'])).toBe('EDITOR');
    expect(requiredCommerceRole('POST', ['orders', 'o1', 'notes'])).toBe('EDITOR');
    expect(requiredCommerceRole('GET', ['settings'])).toBe('ADMIN');
    expect(requiredCommerceRole('POST', ['providers', 'paypal', 'test'])).toBe('ADMIN');
    expect(requiredCommerceRole('DELETE', ['orders', 'o1'])).toBe('ADMIN');
  });
});
