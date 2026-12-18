/** Spec 053 + 050: forms travel with export, backup and restore; submissions never do. */
import { describe, it, expect } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../src/shared/database/client.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
// These tests edit packages by hand, which only a package without a manifest allows (spec 064)
import { unsealPackage } from '../../src/modules/transfer/manifest.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createBackup, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { createOrganization } from './fixtures.js';

const def = (label: string) => ({ version: 1, layout: 'single', fields: [{ key: 'email', type: 'email', label, required: true }] });

async function seedForms(organizationId: string) {
  const contact = await prisma.form.create({
    data: {
      organizationId,
      key: 'contact',
      name: 'Contact',
      status: 'published',
      publishedVersion: 2,
      definition: def('Email (draft)') as Prisma.InputJsonValue,
      settings: { notify: { to: ['info@example.com'] }, spam: { block_words: ['casino'] } },
      responseCount: 7,
      versions: { create: [{ version: 1, definition: def('Old') }, { version: 2, definition: def('Email') }] },
    },
  });
  await prisma.form.create({ data: { organizationId, key: 'draft-form', name: 'Draft', definition: def('X') as Prisma.InputJsonValue } });
  await prisma.formSubmission.create({ data: { organizationId, form: 'contact', formId: contact.id, email: 'ada@example.com', answers: { email: 'ada@example.com' } } });
  return contact;
}

describe('forms in transfer (database)', () => {
  it('exports forms with their published version and never submissions', async () => {
    const org = await createOrganization('src');
    await seedForms(org.id);
    const pkg = unsealPackage(await exportPackage(org.id));
    expect(pkg.forms).toEqual([
      {
        key: 'contact',
        name: 'Contact',
        description: null,
        status: 'published',
        definition: def('Email (draft)'),
        settings: { notify: { to: ['info@example.com'] }, spam: { block_words: ['casino'] } },
        published: { version: 2, definition: def('Email') },
      },
      { key: 'draft-form', name: 'Draft', description: null, status: 'draft', definition: def('X'), settings: {}, published: null },
    ]);
    expect(JSON.stringify(pkg)).not.toContain('ada@example.com');
    const sel = unsealPackage(await exportPackage(org.id, { items: ['form:contact'] }));
    expect(sel.forms.map((f) => f.key)).toEqual(['contact']);
    expect((unsealPackage(await exportPackage(org.id, { items: ['pages'] }))).forms).toEqual([]);
  });

  it('imports into another environment: published forms are live there, and merge updates them', async () => {
    const src = await createOrganization('a');
    await seedForms(src.id);
    const pkg = unsealPackage(await exportPackage(src.id));
    const dst = await createOrganization('b');
    const report = await importPackage(dst.id, pkg);
    expect(report.created.forms).toBe(2);
    expect(report.warnings).toEqual([]);
    const contact = await prisma.form.findFirstOrThrow({ where: { organizationId: dst.id, key: 'contact' }, include: { versions: true } });
    expect(contact).toMatchObject({ status: 'published', publishedVersion: 1, responseCount: 0 });
    expect(contact.versions[0]!.definition).toEqual(def('Email'));
    expect(await prisma.formSubmission.count({ where: { organizationId: dst.id } })).toBe(0);

    // Merge again with a changed published definition: a new version
    const changed = { ...pkg, forms: pkg.forms.map((f) => (f.key === 'contact' ? { ...f, published: { version: 3, definition: def('Changed') } } : f)) };
    const again = await importPackage(dst.id, changed);
    expect(again.updated.forms).toBe(2);
    const after = await prisma.form.findFirstOrThrow({ where: { organizationId: dst.id, key: 'contact' } });
    expect(after.publishedVersion).toBe(2);
    // Unchanged: no new version
    await importPackage(dst.id, changed);
    expect((await prisma.form.findFirstOrThrow({ where: { organizationId: dst.id, key: 'contact' } })).publishedVersion).toBe(2);
  });

  it('warns about invalid settings or definitions instead of failing', async () => {
    const src = await createOrganization('c');
    const pkg = unsealPackage(await exportPackage(src.id));
    const report = await importPackage(src.id, {
      ...pkg,
      forms: [{ key: 'bad', name: 'Bad', description: null, status: 'published', definition: { fields: [{ key: 'a', type: 'single_choice' }] }, settings: { nope: 1 }, published: { version: 1, definition: { fields: [{ key: 'a', type: 'single_choice' }] } } }],
    } as never);
    expect(report.created.forms).toBe(1);
    expect(report.warnings.join('\n')).toMatch(/bad.*settings/i);
    expect(report.warnings.join('\n')).toMatch(/bad.*not published/i);
    expect(await prisma.form.findFirstOrThrow({ where: { organizationId: src.id, key: 'bad' } })).toMatchObject({ status: 'draft', publishedVersion: null, settings: {} });
  });

  it('backs up and restores forms, keeping forms that still have responses', async () => {
    const org = await createOrganization('d');
    const contact = await seedForms(org.id);
    const backup = await createBackup(org.id, {});
    expect(backup.counts.forms).toBe(2);
    await prisma.form.update({ where: { id: contact.id }, data: { name: 'Renamed' } });
    await prisma.form.create({ data: { organizationId: org.id, key: 'later', name: 'Later' } });
    await restoreBackup(org.id, backup.id, {});
    const forms = await prisma.form.findMany({ where: { organizationId: org.id }, orderBy: { key: 'asc' } });
    expect(forms.map((f) => [f.key, f.name])).toEqual([['contact', 'Contact'], ['draft-form', 'Draft']]);
    // The contact form kept its id, so its responses are still there
    expect(forms[0]!.id).toBe(contact.id);
    expect(await prisma.formSubmission.count({ where: { formId: contact.id } })).toBe(1);
  });
});
