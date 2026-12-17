import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    auditLog: { findMany: vi.fn() },
    environment: { findMany: vi.fn() },
    tenantMember: { findMany: vi.fn() },
  },
}));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async () => 'cms_write_' + 'a'.repeat(32)),
}));

import { prisma } from '../../../src/lib/db';
import { getProxyKey } from '../../../src/lib/environment-keys';
import {
  apiCategory,
  fromAdmin,
  fromApi,
  mergeTimelines,
  getUnifiedTimeline,
  unifiedToCsv,
} from '../../../src/lib/audit/unified';

const adminLog = (id: string, ts: string, extra: Record<string, unknown> = {}) => ({
  id,
  timestamp: new Date(ts),
  actorType: 'USER',
  actorId: 'u1',
  actorEmail: 'ada@example.com',
  action: 'people.member.updated',
  category: 'ADMIN',
  outcome: 'SUCCESS',
  resourceType: 'member',
  resourceId: 'm1',
  resourceName: null,
  tenantId: 't1',
  environmentId: null,
  ipAddress: '1.2.3.4',
  userAgent: 'UA',
  requestId: 'r1',
  metadata: {},
  ...extra,
});

const apiEvent = (id: string, ts: string, extra: Record<string, unknown> = {}) => ({
  id,
  timestamp: ts,
  actor: { type: 'user', id: 'tok', label: 'ada@example.com' },
  action: 'content.page.updated',
  outcome: 'success',
  resource: { type: 'page', id: 'landing/home', name: null },
  request: { method: 'PATCH', path: '/v2/pages/landing/home/', status: 200, request_id: 'r2', ip: '5.6.7.8', user_agent: 'node' },
  metadata: { fields: ['title'] },
  ...extra,
});

describe('unified audit timeline (spec 056)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CMS_API_URL', 'http://api.test');
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(prisma.environment.findMany).mockImplementation((async (args: { where: { id?: string } }) =>
      [
        { id: 'e1', name: 'Development' },
        { id: 'e2', name: 'Production' },
      ].filter((e) => !args.where.id || e.id === args.where.id)) as never);
    vi.mocked(prisma.tenantMember.findMany).mockResolvedValue([{ userId: 'u1' }] as never);
    vi.mocked(prisma.auditLog.findMany).mockResolvedValue([adminLog('a1', '2026-12-10T10:00:00Z'), adminLog('a2', '2026-12-08T10:00:00Z')] as never);
    fetchMock.mockImplementation(async (url: string) => {
      const env = new URL(url).searchParams.get('_env');
      void env;
      return new Response(JSON.stringify({ data: [apiEvent('p1', '2026-12-09T10:00:00Z')], meta: { next_cursor: null } }), { status: 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('maps API actions to Admin categories', () => {
    expect(apiCategory('content.page.updated')).toBe('CONTENT');
    expect(apiCategory('media.uploaded')).toBe('MEDIA');
    expect(apiCategory('webhook.delivery.failed')).toBe('WEBHOOK');
    expect(apiCategory('keys.token.created')).toBe('API_KEY');
    expect(apiCategory('provisioning.token.registered')).toBe('API_KEY');
    expect(apiCategory('access.denied')).toBe('AUTH');
    expect(apiCategory('auth.login')).toBe('AUTH');
    expect(apiCategory('audit.pruned')).toBe('SYSTEM');
    expect(apiCategory('schema.page_type.created')).toBe('ADMIN');
  });

  it('marks each row with its source', () => {
    expect(fromAdmin(adminLog('a1', '2026-12-10T10:00:00Z') as never)).toMatchObject({ id: 'admin:a1', source: 'admin', actorLabel: 'ada@example.com' });
    expect(fromApi(apiEvent('p1', '2026-12-09T10:00:00Z') as never, { id: 'e1', name: 'Development' })).toMatchObject({
      id: 'api:e1:p1',
      source: 'api',
      environmentId: 'e1',
      environmentName: 'Development',
      outcome: 'SUCCESS',
      category: 'CONTENT',
      actorType: 'USER',
      actorLabel: 'ada@example.com',
      method: 'PATCH',
      status: 200,
    });
  });

  it('merges lists newest first and gives a cursor for the next page', () => {
    const a = [fromAdmin(adminLog('a1', '2026-12-10T00:00:00Z') as never), fromAdmin(adminLog('a2', '2026-12-07T00:00:00Z') as never)];
    const b = [fromApi(apiEvent('p1', '2026-12-09T00:00:00Z') as never, { id: 'e1', name: 'Dev' }), fromApi(apiEvent('p2', '2026-12-08T00:00:00Z') as never, { id: 'e1', name: 'Dev' })];
    const page = mergeTimelines([a, b], 3);
    expect(page.entries.map((e) => e.id)).toEqual(['admin:a1', 'api:e1:p1', 'api:e1:p2']);
    expect(page.nextBefore).toBe('2026-12-08T00:00:00.000Z');
    expect(mergeTimelines([a, b], 10).nextBefore).toBeNull();
  });

  it('merges the tenant\'s Admin entries with every environment\'s API events', async () => {
    const result = await getUnifiedTimeline('t1', { limit: 10 });
    expect(result.entries.map((e) => e.id)).toEqual(['admin:a1', 'api:e1:p1', 'api:e2:p1', 'admin:a2']);
    expect(getProxyKey).toHaveBeenCalledWith('e1', 'WRITE');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^http:\/\/api\.test\/v2\/admin\/audit\/\?/);
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer cms_write_' + 'a'.repeat(32) });
    expect(result.apiErrors).toEqual([]);
  });

  it('shows members\' sign-ins in the tenant timeline', async () => {
    await getUnifiedTimeline('t1', { limit: 10, source: 'admin' });
    const where = vi.mocked(prisma.auditLog.findMany).mock.calls[0][0]!.where as { AND: unknown[] };
    expect(JSON.stringify(where)).toContain('"category":"AUTH"');
    expect(JSON.stringify(where)).toContain('"u1"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('filters to one environment', async () => {
    await getUnifiedTimeline('t1', { limit: 10, environmentId: 'e2' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getProxyKey).toHaveBeenCalledWith('e2', 'WRITE');
    const where = vi.mocked(prisma.auditLog.findMany).mock.calls[0][0]!.where as { AND: unknown[] };
    expect(JSON.stringify(where)).toContain('"environmentId":"e2"');
  });

  it('passes filters to the API and to the Admin query', async () => {
    await getUnifiedTimeline('t1', { limit: 10, environmentId: 'e1', outcome: 'DENIED', actor: 'ada', resourceType: 'page', search: 'home', startDate: new Date('2026-12-01T00:00:00Z'), before: '2026-12-09T00:00:00.000Z' });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get('outcome')).toBe('denied');
    expect(url.searchParams.get('actor')).toBe('ada');
    expect(url.searchParams.get('resource_type')).toBe('page');
    expect(url.searchParams.get('q')).toBe('home');
    expect(url.searchParams.get('from')).toBe('2026-12-01T00:00:00.000Z');
    expect(url.searchParams.get('to')).toBe('2026-12-08T23:59:59.999Z');
    const where = JSON.stringify(vi.mocked(prisma.auditLog.findMany).mock.calls[0][0]!.where);
    expect(where).toContain('"outcome":"DENIED"');
    expect(where).toContain('"resourceType":"page"');
  });

  it('filters API events by category', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [apiEvent('p1', '2026-12-09T10:00:00Z'), apiEvent('p2', '2026-12-09T09:00:00Z', { action: 'media.uploaded' })], meta: { next_cursor: null } }))
    );
    const result = await getUnifiedTimeline('t1', { limit: 10, environmentId: 'e1', source: 'api', category: 'MEDIA' });
    expect(result.entries.map((e) => e.action)).toEqual(['media.uploaded']);
  });

  it('still shows the Admin log when an environment\'s API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    const result = await getUnifiedTimeline('t1', { limit: 10 });
    expect(result.entries.map((e) => e.source)).toEqual(['admin', 'admin']);
    expect(result.apiErrors).toEqual([
      { environmentId: 'e1', name: 'Development', error: expect.any(String) },
      { environmentId: 'e2', name: 'Production', error: expect.any(String) },
    ]);
  });

  it('exports CSV with a source column, defusing spreadsheet formulas', () => {
    const csv = unifiedToCsv([
      fromApi(apiEvent('p1', '2026-12-09T10:00:00Z', { resource: { type: 'page', id: '=HYPERLINK("x")', name: null } }) as never, { id: 'e1', name: 'Dev' }),
    ]);
    const [header, row] = csv.trim().split('\n');
    expect(header.split(',').slice(0, 3)).toEqual(['timestamp', 'source', 'environment']);
    expect(row).toContain('api,Dev');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
