import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * API keys are for Owners, Admins and super admins only, in the environment's own tenant, and lists never carry
 * secret values. Members are t-1; environment e-1 is in t-1, e-other in another tenant.
 */
const state = vi.hoisted(() => ({
  role: 'VIEWER' as string | null,
  envRole: null as string | null,
  superAdmin: false,
}));

const keyRow = {
  id: 'k-1',
  name: 'Site',
  keyHash: 'HASH-SECRET',
  keyPrefix: 'cms_read_a',
  keyEncrypted: 'SEALED-SECRET',
  type: 'READ',
  role: 'PRIMARY',
  status: 'ACTIVE',
  environmentId: 'e-1',
  primaryKeyId: null,
  gracePeriodDays: 7,
  lastUsedAt: null,
  usageCount: 0,
  expiresAt: null,
  createdAt: new Date('2026-01-01'),
  createdById: 'u-1',
  createdBy: { id: 'u-1', name: 'Ada', email: 'ada@example.com' },
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  primaryKey: null,
  secondaryKeys: [],
};

const prisma = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  tenantMember: { findUnique: vi.fn(), findFirst: vi.fn() },
  environment: { findUnique: vi.fn() },
  apiKey: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
}));
vi.mock('../../../src/lib/db', () => ({ prisma }));
vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async () => false),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
const session = () => ({ user: { id: 'u-1', email: 'u@example.com', isSuperAdmin: state.superAdmin }, session: { id: 's-1' } });
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: vi.fn(async () => session()) } } }));
vi.mock('../../../src/lib/auth-server', () => ({ getServerSession: vi.fn(async () => session()) }));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(), logAuditEvent: vi.fn() }));
vi.mock('../../../src/lib/environment-keys', () => ({ issueEnvironmentKey: vi.fn(), getProxyKey: vi.fn() }));
vi.mock('../../../src/lib/api-key-rotation', () => ({
  getEnvironmentKeys: vi.fn(async () => [keyRow]),
  rotateApiKey: vi.fn(async () => ({ newPrimary: keyRow, newPrimaryKey: 'cms_read_x', oldPrimary: keyRow })),
  extendSecondaryKey: vi.fn(async () => keyRow),
  generateSecondaryKey: vi.fn(async () => ({ secondaryKey: keyRow, key: 'cms_read_x' })),
  revokeApiKey: vi.fn(async () => keyRow),
}));

import * as apiKeys from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/api-keys/route';
import * as apiKey from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/api-keys/[keyId]/route';
import * as keys from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/route';
import * as key from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/route';
import * as rotate from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/rotate/route';
import * as extend from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/extend/route';
import * as secondary from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/secondary/route';
import * as environment from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/route';

type Params = { tenantId: string; environmentId: string; keyId: string };
type Handler = (req: NextRequest, ctx: { params: Promise<Params> }) => Promise<Response>;
const ctx = (environmentId = 'e-1') => ({ params: Promise.resolve({ tenantId: 't-1', environmentId, keyId: 'k-1' }) });
const req = (method: string) =>
  new NextRequest('http://localhost:3801/api/x', {
    method,
    ...(method !== 'GET' && { body: '{"name":"x","type":"READ"}', headers: { 'content-type': 'application/json' } }),
  });

const handlers: Array<[string, string, Handler]> = [
  ['api-keys', 'GET', apiKeys.GET as Handler],
  ['api-keys', 'POST', apiKeys.POST as Handler],
  ['api-keys/[keyId]', 'DELETE', apiKey.DELETE as Handler],
  ['keys', 'GET', keys.GET as Handler],
  ['keys', 'POST', keys.POST as Handler],
  ['keys/[keyId]', 'GET', key.GET as Handler],
  ['keys/[keyId]', 'DELETE', key.DELETE as Handler],
  ['keys/[keyId]/rotate', 'POST', rotate.POST as Handler],
  ['keys/[keyId]/extend', 'POST', extend.POST as Handler],
  ['keys/[keyId]/secondary', 'POST', secondary.POST as Handler],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.role = 'VIEWER';
  state.envRole = null;
  state.superAdmin = false;
  prisma.user.findUnique.mockImplementation(async () => ({ isSuperAdmin: state.superAdmin }));
  const membership = () =>
    state.role ? { id: 'm-1', role: state.role, environmentAccess: state.envRole ? [{ role: state.envRole }] : [] } : null;
  prisma.tenantMember.findUnique.mockImplementation(async () => membership());
  // Old-style checks ask for a role list: answer like the database would
  prisma.tenantMember.findFirst.mockImplementation(async ({ where }: { where: { role?: { in: string[] } } }) => {
    const m = membership();
    if (!m) return null;
    return where.role && !where.role.in.includes(m.role) ? null : m;
  });
  prisma.environment.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === 'e-1'
      ? { id: 'e-1', tenantId: 't-1', name: 'Development', tenant: { id: 't-1', name: 'T', slug: 't' }, apiKeys: [{ id: 'k-1', name: 'Site', keyPrefix: 'cms_read_a' }] }
      : where.id === 'e-other'
        ? { id: 'e-other', tenantId: 't-2', name: 'Other', tenant: { id: 't-2', name: 'Other', slug: 'other' }, apiKeys: [] }
        : null
  );
  prisma.apiKey.findMany.mockResolvedValue([keyRow]);
  prisma.apiKey.findFirst.mockImplementation(async ({ where }: { where: { environmentId: string } }) => (where.environmentId === 'e-1' ? keyRow : null));
  prisma.apiKey.findUnique.mockResolvedValue(keyRow);
});

describe('API keys: Owners, Admins and super admins only', () => {
  it.each(handlers)('%s %s refuses Viewers', async (_n, method, handler) => {
    const res = await handler(req(method), ctx());
    expect(res.status).toBe(403);
    expect(prisma.apiKey.findMany).not.toHaveBeenCalled();
  });

  it.each(handlers)('%s %s refuses Editors', async (_n, method, handler) => {
    state.role = 'EDITOR';
    expect((await handler(req(method), ctx())).status).toBe(403);
  });

  it.each(handlers)('%s %s honours a per-environment role below Admin', async (_n, method, handler) => {
    state.role = 'ADMIN';
    state.envRole = 'VIEWER';
    expect((await handler(req(method), ctx())).status).toBe(403);
  });

  it.each(handlers)('%s %s refuses an environment of another tenant', async (_n, method, handler) => {
    state.role = 'OWNER';
    const res = await handler(req(method), ctx('e-other'));
    expect(res.status).toBe(404);
    expect(prisma.apiKey.findMany).not.toHaveBeenCalled();
  });

  it('lists keys for Admins and super admins, without secret values', async () => {
    for (const setup of [() => (state.role = 'ADMIN'), () => ((state.role = null), (state.superAdmin = true))]) {
      setup();
      for (const handler of [apiKeys.GET, keys.GET, key.GET] as Handler[]) {
        const res = await handler(req('GET'), ctx());
        expect(res.status).toBe(200);
        const text = await res.text();
        expect(text).toContain('cms_read_a');
        expect(text).not.toContain('HASH-SECRET');
        expect(text).not.toContain('SEALED-SECRET');
      }
    }
  });
});

describe('environment detail', () => {
  it('leaves API keys out for members below Admin', async () => {
    state.role = 'EDITOR';
    const res = await (environment.GET as Handler)(req('GET'), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.environment.name).toBe('Development');
    expect(body.environment.apiKeys).toBeUndefined();
  });

  it('includes key names and prefixes for Admins', async () => {
    state.role = 'ADMIN';
    const body = await (await (environment.GET as Handler)(req('GET'), ctx())).json();
    expect(body.environment.apiKeys).toEqual([{ id: 'k-1', name: 'Site', keyPrefix: 'cms_read_a' }]);
  });
});
