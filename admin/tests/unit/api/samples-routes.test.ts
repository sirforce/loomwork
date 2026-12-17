import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({ user: { id: 'u1', email: 'ada@example.com' }, session: { id: 's1' } })),
    },
  },
}));
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => ({ isSuperAdmin: false })) },
    session: { findFirst: vi.fn(async () => ({ activeTenantId: 't1', activeEnvironmentId: 'e1' })) },
    environment: { findUnique: vi.fn(async () => ({ id: 'e1', tenantId: 't1' })) },
  },
}));
vi.mock('../../../src/lib/permissions', () => ({
  checkPermission: vi.fn(async () => ({ allowed: true, role: 'ADMIN' })),
}));
vi.mock('../../../src/lib/demo-visitor', () => ({ isDemoVisitor: vi.fn(async () => false) }));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock('../../../src/lib/samples', async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
  return {
    ...original,
    loadSampleIndex: vi.fn(),
    findSample: vi.fn(),
    fetchSamplePackage: vi.fn(),
    importSample: vi.fn(),
  };
});

import { auth } from '../../../src/lib/auth';
import { prisma } from '../../../src/lib/db';
import { checkPermission } from '../../../src/lib/permissions';
import { isDemoVisitor } from '../../../src/lib/demo-visitor';
import { recordAudit } from '../../../src/lib/audit';
import { loadSampleIndex, findSample, fetchSamplePackage, importSample, SampleError } from '../../../src/lib/samples';
import { GET as listSamples } from '../../../src/app/api/samples/route';
import { POST as importRoute } from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/samples/import/route';

const sample = {
  name: 'Relay',
  set: 'relay',
  description: 'SaaS',
  starter: 'sveltekit',
  counts: { pages: 2 },
  size: 10,
  preview_image: 'file:///srv/samples/relay.preview.png',
  sha256: 'a'.repeat(64),
  url: 'file:///srv/samples/relay.loomwork.json',
};
const report = { dry_run: true, mode: 'merge', created: { pages: 2 }, updated: {}, skipped: {}, deleted: {}, warnings: [] };

const params = { params: Promise.resolve({ tenantId: 't1', environmentId: 'e1' }) };
const post = (body: unknown) =>
  new NextRequest('http://x/api/tenants/t1/environments/e1/samples/import', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadSampleIndex).mockResolvedValue({
    source: 'dir',
    location: '/srv/samples',
    index: { version: 1, generated_at: null, samples: [sample] },
  });
  vi.mocked(findSample).mockResolvedValue(sample);
  vi.mocked(fetchSamplePackage).mockResolvedValue(Buffer.from('{"format":"loomwork-package"}'));
  vi.mocked(importSample).mockResolvedValue(report as never);
});

describe('GET /api/samples', () => {
  it('lists the gallery for tenant admins, without file paths', async () => {
    const res = await listSamples(new NextRequest('http://x/api/samples'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('dir');
    expect(body.samples).toHaveLength(1);
    expect(body.samples[0]).toMatchObject({ set: 'relay', preview_image: '/api/samples/relay/preview', download_url: null });
    expect(body.samples[0].url).toBeUndefined();
    expect(checkPermission).toHaveBeenCalledWith('u1', 't1', 'e1', 'ADMIN');
  });

  it('needs a session', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null as never);
    expect((await listSamples(new NextRequest('http://x/api/samples'))).status).toBe(401);
  });

  it('refuses editors and viewers', async () => {
    vi.mocked(checkPermission).mockResolvedValueOnce({ allowed: false, role: 'EDITOR', reason: 'Requires ADMIN role or higher' });
    expect((await listSamples(new NextRequest('http://x/api/samples'))).status).toBe(403);
  });

  it('refuses demo visitors', async () => {
    vi.mocked(isDemoVisitor).mockResolvedValueOnce(true);
    expect((await listSamples(new NextRequest('http://x/api/samples'))).status).toBe(403);
    expect(loadSampleIndex).not.toHaveBeenCalled();
  });

  it('lets super admins in without an active tenant', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ isSuperAdmin: true } as never);
    vi.mocked(prisma.session.findFirst).mockResolvedValueOnce(null as never);
    expect((await listSamples(new NextRequest('http://x/api/samples'))).status).toBe(200);
  });

  it('passes on index problems with their status', async () => {
    vi.mocked(loadSampleIndex).mockRejectedValueOnce(new SampleError(502, 'The sample index answered 500.'));
    const res = await listSamples(new NextRequest('http://x/api/samples'));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/answered 500/);
  });
});

describe('POST /api/tenants/:tenantId/environments/:environmentId/samples/import', () => {
  it('runs a dry run for an admin and records it', async () => {
    const res = await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params);
    expect(res.status).toBe(200);
    expect((await res.json()).report).toEqual(report);
    expect(checkPermission).toHaveBeenCalledWith('u1', 't1', 'e1', 'ADMIN');
    expect(findSample).toHaveBeenCalledWith('relay');
    expect(importSample).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't1', environmentId: 'e1', mode: 'merge', dryRun: true, actorEmail: 'ada@example.com' })
    );
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'data.sample.dry_run', category: 'ADMIN', outcome: 'SUCCESS', resourceId: 'relay', tenantId: 't1', environmentId: 'e1' })
    );
  });

  it('imports with replace and records the import', async () => {
    vi.mocked(importSample).mockResolvedValueOnce({ ...report, dry_run: false, mode: 'replace' } as never);
    const res = await importRoute(post({ set: 'relay', mode: 'replace', dryRun: false }), params);
    expect(res.status).toBe(200);
    expect(importSample).toHaveBeenCalledWith(expect.objectContaining({ mode: 'replace', dryRun: false }));
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'data.sample.imported', outcome: 'SUCCESS' }));
  });

  it('lets super admins import', async () => {
    vi.mocked(checkPermission).mockResolvedValueOnce({ allowed: true, role: 'OWNER' });
    expect((await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params)).status).toBe(200);
  });

  it.each(['VIEWER', 'EDITOR'])('refuses %s', async (role) => {
    vi.mocked(checkPermission).mockResolvedValueOnce({ allowed: false, role: role as never, reason: 'Requires ADMIN role or higher' });
    const res = await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params);
    expect(res.status).toBe(403);
    expect(importSample).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'data.sample.dry_run', outcome: 'DENIED' }));
  });

  it('refuses demo visitors whatever their role', async () => {
    vi.mocked(isDemoVisitor).mockResolvedValueOnce(true);
    const res = await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params);
    expect(res.status).toBe(403);
    expect(fetchSamplePackage).not.toHaveBeenCalled();
    expect(importSample).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'DENIED' }));
  });

  it('needs a session', async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null as never);
    expect((await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params)).status).toBe(401);
  });

  it('validates the body', async () => {
    expect((await importRoute(post({ set: 'relay', mode: 'skip_existing', dryRun: true }), params)).status).toBe(400);
    expect((await importRoute(post({ set: 'relay', mode: 'merge' }), params)).status).toBe(400);
    expect((await importRoute(post({ set: '../x', mode: 'merge', dryRun: true }), params)).status).toBe(400);
    expect(importSample).not.toHaveBeenCalled();
  });

  it("404s for another tenant's environment", async () => {
    vi.mocked(prisma.environment.findUnique).mockResolvedValueOnce({ id: 'e1', tenantId: 'other' } as never);
    expect((await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params)).status).toBe(404);
  });

  it('answers 422 with the message when the sha256 does not match, and imports nothing', async () => {
    vi.mocked(fetchSamplePackage).mockRejectedValueOnce(
      new SampleError(422, `The "relay" package doesn't match its published checksum (sha256). Nothing was imported.`)
    );
    const res = await importRoute(post({ set: 'relay', mode: 'merge', dryRun: false }), params);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/checksum/);
    expect(importSample).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'data.sample.imported', outcome: 'FAILURE' }));
  });

  it('answers 500 for unexpected errors', async () => {
    vi.mocked(importSample).mockRejectedValueOnce(new Error('boom'));
    const res = await importRoute(post({ set: 'relay', mode: 'merge', dryRun: true }), params);
    expect(res.status).toBe(500);
  });
});
