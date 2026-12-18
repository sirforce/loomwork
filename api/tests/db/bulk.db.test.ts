/**
 * Bulk operations must only ever touch the caller's own organization's content.
 *
 * The /v2/bulk* HTTP routes are unregistered until spec 051 (Admin UI identities).
 * These tests cover the service layer only, so the ownership checks stay enforced
 * when the routes are wired back up.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { bulkService } from '../../src/modules/bulk/bulk.service.js';
import { createOrganization, createPage } from './fixtures.js';

describe('BulkService tenant scoping (database)', () => {
  let orgA: string;
  let orgB: string;

  beforeEach(async () => {
    orgA = (await createOrganization('org-a')).id;
    orgB = (await createOrganization('org-b')).id;
  });

  it("refuses to change another organization's content", async () => {
    const victim = await createPage(orgA, 'secret-draft');

    for (const op of ['PUBLISH', 'UNPUBLISH', 'DELETE', 'HARD_DELETE'] as const) {
      await expect(bulkService.processItem(orgB, op, 'PAGE', victim.id, null)).rejects.toThrow(/not found/i);
    }

    const after = await prisma.page.findUnique({ where: { id: victim.id } });
    expect(after).toMatchObject({ status: 'DRAFT', deletedAt: null });
  });

  it("changes the caller's own content", async () => {
    const own = await createPage(orgA, 'mine');
    await bulkService.processItem(orgA, 'PUBLISH', 'PAGE', own.id, null);
    expect((await prisma.page.findUnique({ where: { id: own.id } }))?.status).toBe('PUBLISHED');
  });

  it('creates a bulk operation without parameters', async () => {
    const own = await createPage(orgA, 'mine');
    const user = await prisma.user.create({
      data: { organizationId: orgA, email: 'editor@example.com', name: 'Editor', password: 'x', role: 'EDITOR' },
    });
    const op = await bulkService.createBulkOperation(orgA, user.id, {
      operation: 'publish',
      content_type: 'page',
      content_ids: [own.id],
    });
    expect(op).toMatchObject({ status: expect.any(String) });
    const stored = await prisma.bulkOperation.findFirst({ where: { organizationId: orgA } });
    expect(stored?.parameters).toBeNull();
  });
});
