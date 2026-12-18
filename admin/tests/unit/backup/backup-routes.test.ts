import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSession = vi.fn();
const users: Record<string, { isSuperAdmin?: boolean; isDemoVisitor?: boolean }> = {};
const members: Array<{ userId: string; tenantId: string; role: string }> = [];

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: (...a: unknown[]) => getSession(...a) } } }));
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => users[where.id] ?? null) },
    tenantMember: {
      findFirst: vi.fn(async ({ where }: { where: { tenantId: string; userId: string; role?: string | { in: string[] } } }) => {
        const hit = members.find((m) => m.userId === where.userId && m.tenantId === where.tenantId);
        if (!hit) return null;
        if (where.role === undefined) return hit;
        const roles = typeof where.role === 'string' ? [where.role] : where.role.in;
        return roles.includes(hit.role) ? hit : null;
      }),
      findUnique: vi.fn(async ({ where }: { where: { userId_tenantId: { userId: string; tenantId: string } } }) => {
        const { userId, tenantId } = where.userId_tenantId;
        const hit = members.find((m) => m.userId === userId && m.tenantId === tenantId);
        return hit ? { ...hit, environmentAccess: [] } : null;
      }),
    },
    environment: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id === 'e-1' ? { id: 'e-1', tenantId: 't-1' } : null)) },
    environmentRole: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_' + 'e'.repeat(32) : null)),
}));
const recordAudit = vi.fn(async () => {});
vi.mock('../../../src/lib/audit', () => ({ recordAudit: (...a: unknown[]) => recordAudit(...(a as [])) }));
vi.mock('../../../src/lib/backup', () => ({
  listBackups: vi.fn(async () => []),
  createTenantBackup: vi.fn(async () => ({ id: 'b1', filename: 'f' })),
  createEnvironmentBackup: vi.fn(async () => ({ id: 'b1', filename: 'f' })),
  getBackup: vi.fn(async () => ({ id: 'b1', tenantId: 't-1', environmentId: 'e-1' })),
  deleteBackup: vi.fn(async () => {}),
}));

import { GET as listNightly } from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/backups/nightly/route';
import { POST as restoreNightly } from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/backups/nightly/[date]/restore/route';
import { GET as getEnvBackup, DELETE as deleteEnvBackup } from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/backups/[backupId]/route';
import { GET as listEnvBackups, POST as createEnvBackup } from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/backups/route';
import { GET as listTenantBackups, POST as createTenantBackup } from '../../../src/app/api/tenants/[tenantId]/backups/route';
import { deleteBackup } from '../../../src/lib/backup';

const signIn = (id: string, email = `${id}@example.com`) => getSession.mockResolvedValue({ user: { id, email }, session: { id: 's' } });
const req = (method = 'GET', body?: unknown) =>
  new NextRequest('http://localhost/api/x', { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
const envParams = { params: Promise.resolve({ tenantId: 't-1', environmentId: 'e-1' }) };
const dateParams = (date: string) => ({ params: Promise.resolve({ tenantId: 't-1', environmentId: 'e-1', date }) });
const backupParams = { params: Promise.resolve({ tenantId: 't-1', environmentId: 'e-1', backupId: 'b1' }) };

describe('backup routes: access (spec 058 §5, fix 8a)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(users)) delete users[k];
    members.length = 0;
    users.owner = {};
    users.admin = {};
    users.editor = {};
    users.super = { isSuperAdmin: true };
    users.visitor = { isDemoVisitor: true };
    members.push(
      { userId: 'owner', tenantId: 't-1', role: 'OWNER' },
      { userId: 'admin', tenantId: 't-1', role: 'ADMIN' },
      { userId: 'editor', tenantId: 't-1', role: 'EDITOR' },
      // A visitor holds a Viewer (or any) role: still never allowed
      { userId: 'visitor', tenantId: 't-1', role: 'OWNER' }
    );
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ configured: true, data: [{ key: 'k', date: '2026-12-16', size: 3 }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  describe('nightly backups', () => {
    it('requires a session', async () => {
      getSession.mockResolvedValue(null);
      expect((await listNightly(req(), envParams)).status).toBe(401);
      expect((await restoreNightly(req('POST', {}), dateParams('2026-12-16'))).status).toBe(401);
    });

    it('lets only owners and super admins list them, never visitors', async () => {
      for (const [user, status] of [['owner', 200], ['super', 200], ['admin', 403], ['editor', 403], ['visitor', 403]] as const) {
        signIn(user);
        expect((await listNightly(req(), envParams)).status, user).toBe(status);
      }
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('passes the list through from the API with the write key and the actor', async () => {
      signIn('owner');
      const res = await listNightly(req(), envParams);
      expect(await res.json()).toEqual({ configured: true, data: [{ key: 'k', date: '2026-12-16', size: 3 }] });
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe('http://localhost:3800/v2/admin/backups/nightly/');
      const h = new Headers((init as RequestInit).headers);
      expect(h.get('authorization')).toBe('Bearer cms_write_' + 'e'.repeat(32));
      expect(h.get('x-loomwork-actor')).toBe('owner@example.com');
    });

    it('404s an environment of another tenant', async () => {
      signIn('owner');
      const res = await listNightly(req(), { params: Promise.resolve({ tenantId: 't-1', environmentId: 'e-other' }) });
      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('restores: dry run, then for real, passing the report through and auditing both', async () => {
      signIn('owner');
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: { dry_run: true, mode: 'replace' } }), { status: 200 }));
      const res = await restoreNightly(req('POST', { dryRun: true }), dateParams('2026-12-16'));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ data: { dry_run: true, mode: 'replace' } });
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe('http://localhost:3800/v2/admin/backups/nightly/2026-12-16/restore/');
      expect((init as RequestInit).method).toBe('POST');
      expect(JSON.parse((init as RequestInit).body as string)).toEqual({ dry_run: true });
      expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'data.nightly_backup.restore_previewed', resourceId: '2026-12-16', tenantId: 't-1', environmentId: 'e-1' }));

      await restoreNightly(req('POST', {}), dateParams('2026-12-16'));
      expect(JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string)).toEqual({ dry_run: false });
      expect(recordAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'data.nightly_backup.restored', outcome: 'SUCCESS' }));
    });

    it('passes API errors through and audits them as failures', async () => {
      signIn('super');
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Nightly backup not found' }), { status: 404 }));
      const res = await restoreNightly(req('POST', {}), dateParams('2026-12-01'));
      expect(res.status).toBe(404);
      expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'FAILURE' }));
    });

    it('refuses restores by admins, editors and visitors', async () => {
      for (const user of ['admin', 'editor', 'visitor']) {
        signIn(user);
        expect((await restoreNightly(req('POST', { dryRun: true }), dateParams('2026-12-16'))).status, user).toBe(403);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects bad dates and modes before calling the API', async () => {
      signIn('owner');
      expect((await restoreNightly(req('POST', {}), dateParams('..%2Fx'))).status).toBe(400);
      expect((await restoreNightly(req('POST', {}), dateParams('2026-12-16.loomwork.json.gz'))).status).toBe(400);
      expect((await restoreNightly(req('POST', { mode: 'wipe' }), dateParams('2026-12-16'))).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('existing backups', () => {
    it('DELETE needs an admin or owner (fix 8a)', async () => {
      for (const [user, status] of [['owner', 200], ['admin', 200], ['super', 200], ['editor', 403], ['visitor', 403]] as const) {
        signIn(user);
        expect((await deleteEnvBackup(req('DELETE'), backupParams)).status, user).toBe(status);
      }
      expect(deleteBackup).toHaveBeenCalledTimes(3);
    });

    it('GET of one backup needs an admin or owner', async () => {
      signIn('editor');
      expect((await getEnvBackup(req(), backupParams)).status).toBe(403);
      signIn('admin');
      expect((await getEnvBackup(req(), backupParams)).status).toBe(200);
    });

    it('environment backups: admins and owners, never visitors', async () => {
      signIn('visitor');
      expect((await listEnvBackups(req(), envParams)).status).toBe(403);
      expect((await createEnvBackup(req('POST', {}), envParams)).status).toBe(403);
      signIn('admin');
      expect((await listEnvBackups(req(), envParams)).status).toBe(200);
      expect((await createEnvBackup(req('POST', {}), envParams)).status).toBe(201);
    });

    it('tenant backups: owners only, never visitors', async () => {
      const tenant = { params: Promise.resolve({ tenantId: 't-1' }) };
      signIn('visitor');
      expect((await listTenantBackups(req(), tenant)).status).toBe(403);
      expect((await createTenantBackup(req('POST', {}), tenant)).status).toBe(403);
      signIn('admin');
      expect((await listTenantBackups(req(), tenant)).status).toBe(403);
      signIn('owner');
      expect((await listTenantBackups(req(), tenant)).status).toBe(200);
      expect((await createTenantBackup(req('POST', {}), tenant)).status).toBe(201);
    });
  });
});
