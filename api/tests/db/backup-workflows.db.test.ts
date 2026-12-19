/**
 * Spec 051 in backups (spec 064): review workflow definitions are configuration and travel in a complete
 * package. Items in review, preview links and bulk operations are work in flight: never in a package, and closed
 * (with the history kept) when a Replace restore replaces the content they point at.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { unsealPackage, verifyPackage } from '../../src/modules/transfer/manifest.js';
import { workflowService } from '../../src/modules/workflow/workflow.service.js';
import { createWorkflowSchema } from '../../src/modules/workflow/workflow.types.js';
import { previewService } from '../../src/modules/preview/preview.service.js';
import { bulkService, setBulkEnqueue } from '../../src/modules/bulk/bulk.service.js';
import { createOrganization, memoryStorage, seedRichContent, REVIEW_PIPELINE } from './fixtures.js';
import type { Actor } from '../../src/shared/actor/index.js';

const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const ana: Actor = { type: 'admin_user', id: 'usr_ana', email: 'ana@source.test', role: 'EDITOR' };

describe('workflows in backups (database)', () => {
  let source: string;
  let home: string;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver as never);
    setBulkEnqueue(async () => undefined);
    source = (await createOrganization('source')).id;
    await seedRichContent(source, storage);
    home = (await prisma.page.findFirstOrThrow({ where: { organizationId: source, slug: 'home' } })).id;
    await workflowService.createWorkflow(source, createWorkflowSchema.parse(REVIEW_PIPELINE));
    await workflowService.createWorkflow(source, createWorkflowSchema.parse({ ...REVIEW_PIPELINE, name: 'Old process', is_default: false }));
    await workflowService.updateWorkflow(source, (await prisma.workflowDefinition.findFirstOrThrow({ where: { name: 'Old process' } })).id, { is_active: false });
  });

  const inFlight = async (organizationId: string) => {
    await workflowService.startWorkflow(organizationId, 'PAGE', home, ana, {});
    await previewService.createPreviewLink(organizationId, 'PAGE', home, ana, { access_type: 'public' });
    await bulkService.createBulkOperation(organizationId, ana, { operation: 'publish', content_type: 'page', content_ids: [home] });
  };

  it('a complete package holds the definitions and says what it leaves out', async () => {
    await inFlight(source);
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    expect(pkg.settings!.workflows!.map((w) => [w.name, w.is_default, w.is_active, w.content_types, w.stages.length])).toEqual([
      ['Editorial', true, true, ['PAGE', 'POST'], 3],
      ['Old process', false, false, ['PAGE', 'POST'], 3],
    ]);
    expect(pkg.manifest!.not_included).toEqual(expect.arrayContaining(['workflow_items_in_review', 'bulk_operations', 'preview_links']));
    expect(verifyPackage(pkg).ok).toBe(true);
    // Nothing of the work in flight, and nobody's address
    const text = JSON.stringify(pkg);
    for (const hidden of ['ana@source.test', 'usr_ana', (await prisma.previewLink.findFirstOrThrow()).token]) expect(text).not.toContain(hidden);
    // A content-only export has no workflows
    expect((await exportPackage(source, { includeMedia: 'reference' })).settings).toBeUndefined();
  });

  it('a Replace restore into the same environment brings the definitions back and closes work in flight', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    // After the backup: one workflow changed, one added, and work in flight on the content
    const editorial = await prisma.workflowDefinition.findFirstOrThrow({ where: { organizationId: source, name: 'Editorial' } });
    await workflowService.updateWorkflow(source, editorial.id, { description: 'Changed after the backup', is_default: false });
    await workflowService.createWorkflow(source, createWorkflowSchema.parse({ ...REVIEW_PIPELINE, name: 'Added later', is_default: true }));
    await inFlight(source);

    const report = await importPackage(source, pkg, { mode: 'replace' });
    expect(report.sections!.find((s) => s.name === 'settings')).toMatchObject({ outcome: 'restored', detail: expect.stringContaining('2 review workflows') });

    const after = await prisma.workflowDefinition.findMany({ where: { organizationId: source }, orderBy: { name: 'asc' } });
    // Restored by name; a workflow made after the backup is kept (deleting one deletes review history), but is no longer the default
    expect(after.map((w) => [w.name, w.isDefault, w.isActive, w.description])).toEqual([
      ['Added later', false, true, null],
      ['Editorial', true, true, null],
      ['Old process', false, false, null],
    ]);
    expect(after.find((w) => w.name === 'Editorial')!.id).toBe(editorial.id);

    // The page was replaced (new id): its review is cancelled with a note, the link is gone, the queued operation stopped
    const review = await prisma.workflowInstance.findFirstOrThrow({ where: { organizationId: source }, include: { history: { orderBy: { createdAt: 'desc' } } } });
    expect(review).toMatchObject({ status: 'CANCELLED', assignedToId: null, assignedTo: null });
    expect(review.completedAt).toBeInstanceOf(Date);
    expect(review.history[0]).toMatchObject({ action: 'CANCEL', actor: { type: 'system', id: 'restore' }, comment: 'The content was replaced by a restore' });
    expect(review.history).toHaveLength(2);
    expect(await prisma.previewLink.count()).toBe(0);
    expect(await prisma.bulkOperation.findFirstOrThrow()).toMatchObject({ status: 'CANCELLED', errorMessage: 'The content was replaced by a restore' });
    expect(report.to_finish!.join(' ')).toMatch(/1 review in progress was cancelled, 1 preview link was removed, 1 bulk operation was stopped/);

    // The item can go through review again, under its new id
    const newHome = await prisma.page.findFirstOrThrow({ where: { organizationId: source, slug: 'home' } });
    expect(newHome.id).not.toBe(home);
    await expect(workflowService.startWorkflow(source, 'PAGE', newHome.id, ana, {})).resolves.toMatchObject({ status: 'in_progress' });
  });

  it('a merge import leaves workflows and work in flight alone', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    await inFlight(source);
    await prisma.workflowDefinition.deleteMany({ where: { organizationId: source, name: 'Old process' } });
    const report = await importPackage(source, pkg, { mode: 'merge' });
    expect(report.sections!.find((s) => s.name === 'settings')).toMatchObject({ outcome: 'skipped' });
    expect(await prisma.workflowDefinition.count({ where: { organizationId: source } })).toBe(1);
    expect(await prisma.workflowInstance.count({ where: { status: 'IN_PROGRESS' } })).toBe(1);
    expect(await prisma.previewLink.count()).toBe(1);
    expect(await prisma.bulkOperation.count({ where: { status: 'PENDING' } })).toBe(1);
  });

  it('on another installation, stages are restored without the people they named', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'inline', complete: true }));
    const target = (await createOrganization('elsewhere')).id;
    const report = await importPackage(target, pkg, { mode: 'replace' });
    expect(report.relation).toBe('other');
    const restored = await prisma.workflowDefinition.findMany({ where: { organizationId: target }, orderBy: { name: 'asc' } });
    expect(restored.map((w) => w.name)).toEqual(['Editorial', 'Old process']);
    const stages = restored[0]!.stages as Array<{ id: string; specificAssignees?: string[]; assignableRoles: string[] }>;
    expect(stages.map((s) => [s.id, s.specificAssignees, s.assignableRoles])).toEqual([['editorial', undefined, ['EDITOR', 'ADMIN']], ['legal', undefined, ['ADMIN']], ['final', undefined, ['OWNER']]]);
    expect(report.to_finish!.join(' ')).toMatch(/named 2 people at their stages/);
    // The source keeps its people
    const kept = (await prisma.workflowDefinition.findFirstOrThrow({ where: { organizationId: source, name: 'Editorial' } })).stages as Array<{ specificAssignees?: string[] }>;
    expect(kept[1]!.specificAssignees).toEqual(['usr_a_admin']);
  });

  it('keeps the stages of a workflow when the package would leave an item at a stage that no longer exists', async () => {
    const before = await exportPackage(source, { includeMedia: 'reference', complete: true });
    // The package's "Editorial" has only the final stage; here an item waits at "editorial". Posts only, so the page is not replaced.
    const pkg = fromFile(unsealPackage(before));
    pkg.settings!.workflows = [{ ...pkg.settings!.workflows![0]!, description: 'From the package', stages: [pkg.settings!.workflows![0]!.stages[2]] }];
    pkg.scope = { kind: 'selection' } as never;
    pkg.pages = [];
    pkg.collection_items = [];
    delete (pkg as { history?: unknown }).history;
    delete (pkg as { schedules?: unknown }).schedules;
    await workflowService.startWorkflow(source, 'PAGE', home, ana, {});

    const report = await importPackage(source, pkg, { mode: 'replace' });
    const editorial = await prisma.workflowDefinition.findFirstOrThrow({ where: { organizationId: source, name: 'Editorial' } });
    expect((editorial.stages as unknown[]).length).toBe(3);
    expect(editorial.description).toBe('From the package');
    expect(await prisma.workflowInstance.count({ where: { status: 'IN_PROGRESS', currentStageId: 'editorial' } })).toBe(1);
    expect(report.to_finish!.join(' ')).toMatch(/"Editorial": items are in review at a stage/);
  });

  it('ignores workflow entries that are not workflows', async () => {
    const pkg = fromFile(unsealPackage(await exportPackage(source, { includeMedia: 'reference', complete: true })));
    await prisma.workflowDefinition.deleteMany({ where: { organizationId: source } });
    pkg.settings!.workflows = [
      null, 'x', { name: '' }, { name: 'No stages', content_types: ['PAGE'], stages: [] }, { name: 'No content', content_types: ['MEDIA'], stages: [{ id: 'a' }] },
      { name: `${'L'.repeat(150)}`, description: 'd'.repeat(900), content_types: ['PAGE', 'nope'], is_default: 'yes', is_active: false, stages: [{ id: 'only', name: 'Only', order: 1, assignableRoles: ['ADMIN'], actions: [{ action: 'APPROVE' }], autoAssignRole: 'ADMIN' }, 7] },
      // Shapes the workflow code would trip over later: refused whole, with a note
      { name: 'Bad role', content_types: ['PAGE'], stages: [{ id: 'a', name: 'A', order: 1, assignableRoles: ['ROOT'], actions: [{ action: 'APPROVE' }] }] },
      { name: 'No actions', content_types: ['PAGE'], stages: [{ id: 'a', name: 'A', order: 1, assignableRoles: ['ADMIN'], actions: [] }] },
      { name: 'Roles not a list', content_types: ['PAGE'], stages: [{ id: 'a', name: 'A', order: 1, assignableRoles: 'ADMIN', actions: 'approve' }] },
      { name: 'Unknown stage', content_types: ['PAGE'], stages: [{ id: 'a', name: 'A', order: 1, assignableRoles: ['ADMIN'], actions: [{ action: 'APPROVE', nextStageId: 'nowhere' }] }] },
    ] as never;
    const report = await importPackage(source, pkg, { mode: 'replace' });
    const rows = await prisma.workflowDefinition.findMany({ where: { organizationId: source } });
    expect(rows).toHaveLength(1);
    expect(report.to_finish!.join(' ')).toMatch(/"Bad role", "No actions", "Roles not a list", "Unknown stage": .* not a valid workflow/);
    // What was stored is what the API would have written
    expect(rows[0]!.stages).toEqual([expect.objectContaining({ id: 'only', assignableRoles: ['ADMIN'], autoAssignRole: 'ADMIN', actions: [expect.objectContaining({ action: 'APPROVE' })], canSkip: false, isFinal: false })]);
    expect(rows[0]).toMatchObject({ contentTypes: ['PAGE'], isDefault: false, isActive: false });
    expect(rows[0]!.name).toHaveLength(100);
    expect(rows[0]!.description).toHaveLength(500);
    expect(rows[0]!.stages).toHaveLength(1);
  });
});
