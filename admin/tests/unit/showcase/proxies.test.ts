/** Spec 058 §2: the proxies ask for masked data and block visitors; the content proxy checks roles. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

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


import * as cms from '../../../src/app/api/cms/[...path]/route';
import * as forms from '../../../src/app/api/forms/[[...path]]/route';
import * as commerce from '../../../src/app/api/commerce/[[...path]]/route';
import { cmsRequiredRole } from '../../../src/lib/cms-proxy-rules';

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });
const req = (url: string, method = 'GET') => new NextRequest(`http://localhost${url}`, { method, ...(method !== 'GET' && { body: '{}', headers: { 'content-type': 'application/json', 'x-loomwork-environment': 'e-1' } }) });
const sentHeaders = (fetchMock: ReturnType<typeof vi.fn>) => new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);

describe('proxies for the demo visitor', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'demo@loomwork.link' }, session: { id: 's-1' } });
    checkPermission.mockResolvedValue({ allowed: true, role: 'VIEWER' });
    isDemoVisitor.mockResolvedValue(true);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks the API for masked data on reads', async () => {
    expect((await forms.GET(req('/api/forms/f1/submissions'), ctx(['f1', 'submissions']))).status).toBe(200);
    expect(sentHeaders(fetchMock).get('x-loomwork-mask-personal-data')).toBe('true');
    fetchMock.mockClear();
    expect((await commerce.GET(req('/api/commerce/orders'), ctx(['orders']))).status).toBe(200);
    expect(sentHeaders(fetchMock).get('x-loomwork-mask-personal-data')).toBe('true');
    fetchMock.mockClear();
    expect((await cms.GET(req('/api/cms/pages/'), ctx(['pages']))).status).toBe(200);
    expect(sentHeaders(fetchMock).get('x-loomwork-mask-personal-data')).toBe('true');
  });

  it('never asks for masking for other people', async () => {
    isDemoVisitor.mockResolvedValue(false);
    await forms.GET(req('/api/forms/f1/submissions'), ctx(['f1', 'submissions']));
    expect(sentHeaders(fetchMock).get('x-loomwork-mask-personal-data')).toBeNull();
  });

  it('blocks changes, exports, keys, webhooks, backups and credentials before calling the API', async () => {
    const blocked: Array<Promise<Response>> = [
      forms.POST(req('/api/forms/f1/publish', 'POST'), ctx(['f1', 'publish'])),
      forms.GET(req('/api/forms/f1/export.csv'), ctx(['f1', 'export.csv'])),
      commerce.GET(req('/api/commerce/orders/export.csv'), ctx(['orders', 'export.csv'])),
      commerce.PATCH(req('/api/commerce/orders/o1', 'PATCH'), ctx(['orders', 'o1'])),
      commerce.GET(req('/api/commerce/settings'), ctx(['settings'])),
      cms.GET(req('/api/cms/admin/webhooks'), ctx(['admin', 'webhooks'])),
      cms.GET(req('/api/cms/admin/tokens'), ctx(['admin', 'tokens'])),
      cms.POST(req('/api/cms/admin/export/', 'POST'), ctx(['admin', 'export'])),
      cms.POST(req('/api/cms/pages/', 'POST'), ctx(['pages'])),
      cms.DELETE(req('/api/cms/media/m1/', 'DELETE'), ctx(['media', 'm1'])),
    ];
    for (const res of await Promise.all(blocked)) {
      expect(res.status).toBe(403);
      expect((await res.json()).error).toMatch(/demo/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('content proxy roles', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'ada@example.com' }, session: { id: 's-1' } });
    isDemoVisitor.mockResolvedValue(false);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('needs an editor to change content and an admin for keys, webhooks and data', () => {
    expect(cmsRequiredRole('GET', ['pages'])).toBe('VIEWER');
    expect(cmsRequiredRole('GET', ['admin', 'page-types'])).toBe('VIEWER');
    expect(cmsRequiredRole('POST', ['pages'])).toBe('EDITOR');
    expect(cmsRequiredRole('DELETE', ['media', 'm1'])).toBe('EDITOR');
    expect(cmsRequiredRole('GET', ['admin', 'webhooks'])).toBe('ADMIN');
    expect(cmsRequiredRole('POST', ['admin', 'webhooks'])).toBe('ADMIN');
    expect(cmsRequiredRole('POST', ['admin', 'import'])).toBe('ADMIN');
    expect(cmsRequiredRole('GET', ['admin', 'tokens'])).toBe('ADMIN');
  });

  it('refuses a viewer who tries to change content', async () => {
    checkPermission.mockResolvedValue({ allowed: false, role: 'VIEWER', reason: 'Requires EDITOR role or higher' });
    const res = await cms.POST(req('/api/cms/pages/', 'POST'), ctx(['pages']));
    expect(res.status).toBe(403);
    expect(checkPermission).toHaveBeenLastCalledWith('u-1', 't-1', 'e-1', 'EDITOR');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
