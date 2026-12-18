/**
 * Two tabs, one session: tab A shows Wayfarer, tab B switched the session to Volta. Each proxy compares the
 * environment the page names (X-Loomwork-Environment) with the session's, and refuses with 409 ENVIRONMENT_CHANGED
 * before anything reaches the API, so tab A can never write into Volta.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSession = vi.fn();
const recordAudit = vi.fn(async () => {});
const sessionUpdate = vi.fn();
const sessionUpdateMany = vi.fn();

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({ ...(await importOriginal() as object), checkPermission: vi.fn(async () => ({ allowed: true, role: 'OWNER' })) }));
vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async () => false),
}));
vi.mock('../../../src/lib/audit/record', () => ({ recordAudit: (...a: unknown[]) => recordAudit(...(a as [])) }));
// The session is in Volta / Production
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    session: {
      findFirst: vi.fn(async () => ({ id: 's-1', activeTenantId: 't-volta', activeEnvironmentId: 'e-volta' })),
      update: (...a: unknown[]) => sessionUpdate(...a),
      updateMany: (...a: unknown[]) => sessionUpdateMany(...a),
    },
    environment: {
      findUnique: vi.fn(async () => ({ id: 'e-volta', name: 'Production', tenant: { id: 't-volta', name: 'Volta' } })),
    },
  },
}));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_' + 'e'.repeat(32) : 'cms_read_' + 'e'.repeat(32))),
}));
vi.mock('../../../src/lib/active-environment', () => ({
  getActiveEnvironmentApiKey: vi.fn(async () => ({
    apiKey: 'cms_write_' + 'e'.repeat(32),
    tenantId: 't-volta',
    environmentId: 'e-volta',
  })),
}));

import * as cms from '../../../src/app/api/cms/[...path]/route';
import * as forms from '../../../src/app/api/forms/[[...path]]/route';
import * as commerce from '../../../src/app/api/commerce/[[...path]]/route';
import { ENVIRONMENT_HEADER, ENVIRONMENT_CHANGED } from '../../../src/lib/proxy-fetch';

type Handler = (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) => Promise<Response>;
type Proxy = { name: string; base: string; path: string[]; module: Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler> };

const proxies: Proxy[] = [
  { name: 'cms', base: '/api/cms/pages/home/', path: ['pages', 'home'], module: cms as unknown as Proxy['module'] },
  { name: 'forms', base: '/api/forms/f-1', path: ['f-1'], module: forms as unknown as Proxy['module'] },
  { name: 'commerce', base: '/api/commerce/settings', path: ['settings'], module: commerce as unknown as Proxy['module'] },
];

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });
const req = (url: string, method: string, environment?: string) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { 'content-type': 'application/json', ...(environment && { [ENVIRONMENT_HEADER]: environment }) },
    ...(method !== 'GET' && method !== 'DELETE' && { body: '{"enabled":true}' }),
  });

describe.each(proxies)('$name proxy: the environment the page shows', ({ name, base, path, module }) => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: 'u-1', email: 'ada@example.com' }, session: { id: 's-1' } });
    recordAudit.mockClear();
    sessionUpdate.mockClear();
    sessionUpdateMany.mockClear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response('{"data":{}}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lets reads without the header through', async () => {
    const res = await module.GET(req(base, 'GET'), ctx(path));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)('refuses a %s without the header, before the API', async (method) => {
    const res = await module[method](req(base, method), ctx(path));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe(ENVIRONMENT_CHANGED);
    expect(body.active.environment).toEqual({ id: 'e-volta', name: 'Production' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a write naming another environment (the stale tab), and records it', async () => {
    const res = await module.PUT(req(base, 'PUT', 'e-wayfarer'), ctx(path));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: ENVIRONMENT_CHANGED,
      error: 'You switched to Volta / Production in another tab. Reload to continue.',
      active: { tenant: { id: 't-volta', name: 'Volta' }, environment: { id: 'e-volta', name: 'Production' } },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.environment_mismatch',
        outcome: 'DENIED',
        metadata: expect.objectContaining({ proxy: name, method: 'PUT', reason: 'mismatch', requested_environment: 'e-wayfarer' }),
      })
    );
  });

  it('refuses a read naming another environment', async () => {
    const res = await module.GET(req(base, 'GET', 'e-wayfarer'), ctx(path));
    expect(res.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not change the session when it refuses', async () => {
    await module.PATCH(req(base, 'PATCH', 'e-wayfarer'), ctx(path));
    expect(sessionUpdate).not.toHaveBeenCalled();
    expect(sessionUpdateMany).not.toHaveBeenCalled();
  });

  it('passes reads and writes naming the active environment', async () => {
    expect((await module.GET(req(base, 'GET', 'e-volta'), ctx(path))).status).toBe(200);
    expect((await module.PUT(req(base, 'PUT', 'e-volta'), ctx(path))).status).toBe(200);
    expect((await module.DELETE(req(base, 'DELETE', 'e-volta'), ctx(path))).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('does not forward the header to the API', async () => {
    await module.PUT(req(base, 'PUT', 'e-volta'), ctx(path));
    const sent = new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);
    expect(sent.get(ENVIRONMENT_HEADER)).toBeNull();
    expect(sent.get('X-Environment-Id')).toBe('e-volta');
  });
});
