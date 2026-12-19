/**
 * Spec 067 in backups (spec 064): HTTP gates are configuration and travel in a complete package like webhooks,
 * never with their signing secret. Back into the same environment they are set back; another environment gets
 * them switched off, each with a new secret, and keeps its own.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { unsealPackage, verifyPackage } from '../../src/modules/transfer/manifest.js';
import { gatesService } from '../../src/modules/hooks/gates.service.js';
import { createGateSchema } from '../../src/modules/hooks/gates.types.js';
import { createOrganization, memoryStorage, seedRichContent } from './fixtures.js';

const fromFile = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const gate = (organizationId: string, over: object) => gatesService.create(organizationId, createGateSchema.parse({ url: 'https://gate.example/check', events: ['content:page:before_publish'], ...over }));

describe('HTTP gates in backups (database)', () => {
  let source: string;
  let legal: Awaited<ReturnType<typeof gate>>;
  let credit: Awaited<ReturnType<typeof gate>>;

  beforeEach(async () => {
    const storage = memoryStorage();
    resetStorageDriver(storage.driver as never);
    source = (await createOrganization('source')).id;
    await seedRichContent(source, storage);
    legal = await gate(source, { name: 'Legal', priority: 5, fail_mode: 'open', timeout_ms: 4000 });
    credit = await gate(source, { name: 'Credit', events: undefined, include_answers: true, is_active: false });
  });

  it('a complete package holds the gates, never a secret', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    expect(pkg.integrations!.hook_gates).toEqual([
      { id: credit.id, name: 'Credit', events: [], url: 'https://gate.example/check', timeout_ms: 2000, fail_mode: 'closed', priority: 100, include_answers: true, is_active: false },
      { id: legal.id, name: 'Legal', events: ['content:page:before_publish'], url: 'https://gate.example/check', timeout_ms: 4000, fail_mode: 'open', priority: 5, include_answers: false, is_active: true },
    ]);
    expect(verifyPackage(pkg).ok).toBe(true);
    const text = JSON.stringify(pkg);
    for (const secret of [legal.secret!, credit.secret!, 'lwh_']) expect(text).not.toContain(secret);
    // A content-only export has no gates
    expect((await exportPackage(source, { includeMedia: 'reference' })).integrations).toBeUndefined();
  });

  it('a Replace restore into the same environment sets the gates back', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    // After the backup: one changed, one deleted, one added
    await gatesService.update(source, legal.id, { url: 'https://changed.example/x', fail_mode: 'closed', is_active: false, priority: 50 });
    await gatesService.remove(source, credit.id);
    await gate(source, { name: 'Added later' });

    const report = await importPackage(source, pkg, { mode: 'replace' });
    const section = report.sections!.find((s) => s.name === 'integrations')!;
    expect(section.detail).toContain('1 HTTP gate added (switched off)');
    expect(section.detail).toContain('1 HTTP gate set back');
    expect(section.detail).toContain('1 HTTP gate removed');

    const after = await prisma.hookGate.findMany({ where: { organizationId: source }, orderBy: { name: 'asc' } });
    expect(after.map((g) => g.name)).toEqual(['Credit', 'Legal']);
    // The gate that still existed: its settings are the package's, its secret is the one it had
    expect(after[1]).toMatchObject({ id: legal.id, url: 'https://gate.example/check', failMode: 'open', isActive: true, priority: 5, timeoutMs: 4000, secret: legal.secret });
    // The gate that was deleted: back under the id form pipelines name, switched off, with a new secret
    expect(after[0]).toMatchObject({ id: credit.id, includeAnswers: true, isActive: false, events: [] });
    expect(after[0]!.secret).toMatch(/^lwh_/);
    expect(after[0]!.secret).not.toBe(credit.secret);
    expect(report.to_finish!.join(' ')).toMatch(/1 HTTP gate was recreated switched off with a new signing secret \(Credit\)/);
  });

  it('another environment gets them switched off with new secrets, and keeps its own', async () => {
    const pkg = fromFile(await exportPackage(source, { includeMedia: 'reference', complete: true }));
    const target = (await createOrganization('target')).id;
    const own = await gate(target, { name: 'Legal', url: 'https://target.example/own' });
    const report = await importPackage(target, pkg, { mode: 'replace' });

    const after = await prisma.hookGate.findMany({ where: { organizationId: target }, orderBy: { name: 'asc' } });
    expect(after.map((g) => [g.name, g.url, g.isActive])).toEqual([
      ['Credit', 'https://gate.example/check', false],
      // Its own gate of the same name is untouched
      ['Legal', 'https://target.example/own', true],
    ]);
    expect(after[1]!.secret).toBe(own.secret);
    expect(after[0]!.id).not.toBe(credit.id);
    expect([legal.secret, credit.secret]).not.toContain(after[0]!.secret);
    expect(report.to_finish!.join(' ')).toMatch(/1 HTTP gate is switched off \(Credit\)/);
    // The source is as it was
    expect(await prisma.hookGate.count({ where: { organizationId: source } })).toBe(2);
  });

  it('ignores gates in a package that are not valid, and events that do not exist', async () => {
    // A package edited by hand (no checksums) is taken as it is: what it says about gates is checked here
    const pkg = fromFile(unsealPackage(await exportPackage(source, { includeMedia: 'reference', complete: true })));
    const target = (await createOrganization('target')).id;
    pkg.integrations!.hook_gates = [
      { id: 'x', name: 'Odd', events: ['content:page:before_publish', 'content:page:before_explode', 'forms:step:before_run'], url: 'https://gate.example/odd', timeout_ms: 999_999, fail_mode: 'whatever', priority: 1.5, include_answers: 'yes', is_active: true } as never,
      { name: '', url: 'https://gate.example/no-name' } as never,
      { name: 'No address' } as never,
      null as never,
      // The same name twice, credentials in an address, an address that is not http(s), a name with a line break
      { name: 'Odd', url: 'https://gate.example/second' } as never,
      { name: 'Creds', url: 'https://user:pass@gate.example/x' } as never,
      { name: 'File', url: 'file:///etc/passwd' } as never,
      { name: 'Two\nlines', url: 'https://gate.example/x' } as never,
      { name: ' padded ', url: 'https://gate.example/x' } as never,
    ];
    await importPackage(target, pkg, { mode: 'replace' });
    const after = await prisma.hookGate.findMany({ where: { organizationId: target } });
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ name: 'Odd', events: ['content:page:before_publish'], timeoutMs: 2000, failMode: 'closed', priority: 100, includeAnswers: false, isActive: false });
  });
});
