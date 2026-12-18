import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async () => false),
}));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({ ...(await importOriginal() as object), checkPermission: vi.fn(async () => ({ allowed: true, role: 'ADMIN' })) }));
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock('../../../src/lib/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'user-1', email: 'ada@example.com' } })) } },
}));

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    session: {
      findFirst: vi.fn(async () => ({ id: 's-1', activeTenantId: 't-1', activeEnvironmentId: 'e-1' })),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    environment: {
      findUnique: vi.fn(async () => ({ id: 'e-1', tenantId: 't-1' })),
      findMany: vi.fn(async () => [{ id: 'e-1', type: 'PRODUCTION', isDefault: true }]),
    },
    user: {
      findUnique: vi.fn(async () => ({ isSuperAdmin: false })),
    },
    tenant: {
      findUnique: vi.fn(async () => ({ id: 't-1' })),
      findFirst: vi.fn(async () => ({ id: 't-1' })),
    },
    tenantMember: {
      findUnique: vi.fn(async () => ({ id: 'm-1' })),
      findFirst: vi.fn(async () => ({ tenantId: 't-1' })),
    },
  },
}));

// Each environment's own key (spec 049), decrypted by environment-keys
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') =>
    type === 'WRITE' ? 'cms_write_' + 'e'.repeat(32) : 'cms_read_' + 'e'.repeat(32)
  ),
}));


import { GET, POST, DELETE } from '../../../src/app/api/cms/[...path]/route';
import { getProxyKey } from '../../../src/lib/environment-keys';

const params = (path: string[]) => ({ params: Promise.resolve({ path }) });

describe('CMS proxy route', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves the trailing slash the CMS API expects', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/media/?page=1');
    await GET(req, params(['media']));

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/v2/media/');
    expect(url.searchParams.get('page')).toBe('1');
  });

  it('does not add a trailing slash that was not requested', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/admin/webhooks');
    await GET(req, params(['admin', 'webhooks']));

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/v2/admin/webhooks');
  });

  it('forwards multipart uploads with their original content type and bytes', async () => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array([0, 255, 1, 254])], { type: 'image/png' }), 'a.png');
    const req = new NextRequest('http://localhost:3801/api/cms/media/', { method: 'POST', body: form, headers: { 'x-loomwork-environment': 'e-1' } });
    const sentType = req.headers.get('content-type')!;

    await POST(req, params(['media']));

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const fwdHeaders = new Headers(init.headers);
    expect(fwdHeaders.get('content-type')).toBe(sentType);
    expect(sentType).toMatch(/^multipart\/form-data; boundary=/);

    // The raw file bytes (not valid UTF-8) must reach the API unchanged
    const forwarded = Array.from(new Uint8Array(init.body as ArrayBuffer)).join(',');
    expect(forwarded).toContain('0,255,1,254');
  });

  it('forwards JSON bodies with a JSON content type', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/media/', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://example.com/a.png' }),
      headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' },
    });
    await POST(req, params(['media']));

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe('{"url":"https://example.com/a.png"}');
    expect(new Headers(init.headers).get('authorization')).toMatch(/^Bearer cms_write_/);
  });

  it('uses the write key for admin routes, even when reading', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/admin/webhooks');
    await GET(req, params(['admin', 'webhooks']));

    const [url, init] = fetchMock.mock.calls[0];
    expect(new Headers((init as RequestInit).headers).get('authorization')).toMatch(/^Bearer cms_write_/);
    expect(new URL(url).searchParams.has('auth_token')).toBe(false);
  });

  it('uses the read key for ordinary content reads', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/posts/');
    await GET(req, params(['posts']));

    const [url, init] = fetchMock.mock.calls[0];
    expect(new Headers((init as RequestInit).headers).get('authorization')).toMatch(/^Bearer cms_read_/);
    expect(new URL(url).searchParams.has('auth_token')).toBe(false);
  });

  it('passes through 204 No Content responses', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const req = new NextRequest('http://localhost:3801/api/cms/admin/webhooks/w1', { method: 'DELETE', headers: { 'x-loomwork-environment': 'e-1' } });
    const res = await DELETE(req, params(['admin', 'webhooks', 'w1']));

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });

  it("uses the active environment's own key, not a shared demo key", async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/posts/');
    await GET(req, params(['posts']));

    expect(getProxyKey).toHaveBeenCalledWith('e-1', 'READ');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer cms_read_' + 'e'.repeat(32));
  });

  it('explains when the environment has no usable key', async () => {
    vi.mocked(getProxyKey).mockResolvedValueOnce(null);
    const res = await GET(new NextRequest('http://localhost:3801/api/cms/posts/'), params(['posts']));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/no active read key/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the write key for draft previews (the API refuses preview with read keys)', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/posts/my-draft/?preview=1');
    await GET(req, params(['posts', 'my-draft']));
    expect(vi.mocked(getProxyKey).mock.lastCall).toEqual(['e-1', 'WRITE']);
  });

  it('names the signed-in person to the API audit log (spec 056)', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/pages/landing/home/', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'x-loomwork-actor': 'mallory@example.com', 'x-loomwork-environment': 'e-1' },
    });
    await POST(req, params(['pages', 'landing', 'home']));
    const fwd = new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers);
    // From the session, never from the incoming request
    expect(fwd.get('x-loomwork-actor')).toBe('ada@example.com');
  });

  it('forwards the request id for correlation', async () => {
    const req = new NextRequest('http://localhost:3801/api/cms/posts/', { headers: { 'x-request-id': 'req-42' } });
    await GET(req, params(['posts']));
    expect(new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers).get('x-request-id')).toBe('req-42');
  });
});
