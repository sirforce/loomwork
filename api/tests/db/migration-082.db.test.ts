/**
 * The form_uploads migration (spec 082) on a database at the commit before it, with forms, responses and drafts
 * that hold files: nothing they hold is changed, the new table is there with its rules, and the rows of a
 * deleted form stay (they are how its files are found). Uses its own scratch database (its name ends in
 * "_test"), dropped afterwards.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL, assertTestDatabaseUrl } from './url.js';

const MIGRATION = '20270111000000_form_uploads';
const scratchUrl = new URL(TEST_DATABASE_URL);
scratchUrl.pathname = `/${assertTestDatabaseUrl(TEST_DATABASE_URL).replace(/_test$/, '')}_mig082_test`;
const SCRATCH = assertTestDatabaseUrl(scratchUrl.toString());
const maintenanceUrl = new URL(TEST_DATABASE_URL);
maintenanceUrl.pathname = '/postgres';

const deploy = (schema: string) =>
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', schema], { env: { ...process.env, DATABASE_URL: scratchUrl.toString() }, stdio: 'pipe' }).toString();

const FILE = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'cv.pdf', type: 'application/pdf', size: 9, url: 'http://blob.test/media/o1/form-uploads/f1/0f8fad5b-d9cb-469f-a165-70867728950e/cv.pdf' };

describe('migration: form uploads, on a database with rows', () => {
  let db: PrismaClient;
  let before: string;
  const rows = <T = Record<string, any>>(sql: string) => db.$queryRawUnsafe<T[]>(sql);

  beforeAll(async () => {
    const maintenance = new PrismaClient({ datasourceUrl: maintenanceUrl.toString() });
    await maintenance.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
    await maintenance.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH}"`);
    await maintenance.$disconnect();

    // The schema as it was one commit ago: every migration but this one
    before = mkdtempSync(join(tmpdir(), 'loomwork-mig082-'));
    cpSync('prisma/schema.prisma', join(before, 'schema.prisma'));
    cpSync('prisma/migrations', join(before, 'migrations'), { recursive: true });
    rmSync(join(before, 'migrations', MIGRATION), { recursive: true });
    deploy(join(before, 'schema.prisma'));

    db = new PrismaClient({ datasourceUrl: scratchUrl.toString() });
    const now = `'2026-12-01 10:00:00'`;
    for (const sql of [
      `insert into "Organization" (id, name, slug, "updatedAt") values ('o1', 'Old', 'old', ${now}), ('o2', 'Other', 'other', ${now})`,
      `insert into "Form" (id, "organizationId", key, name) values ('f1', 'o1', 'jobs', 'Jobs'), ('f2', 'o1', 'other', 'Other')`,
      `insert into "FormSubmission" (id, "organizationId", form, "formId", answers) values ('s1', 'o1', 'jobs', 'f1', '${JSON.stringify({ email: 'a@old.test', cv: FILE })}')`,
      `insert into "FormDraft" (id, "formId", "tokenHash", answers, "expiresAt") values ('d1', 'f1', 'hash-1', '${JSON.stringify({ cv: FILE })}', '2030-01-01')`,
    ]) await db.$executeRawUnsafe(sql);

    expect(deploy('prisma/schema.prisma')).toContain(MIGRATION);
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    if (before) rmSync(before, { recursive: true, force: true });
    const maintenance = new PrismaClient({ datasourceUrl: maintenanceUrl.toString() });
    await maintenance.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`);
    await maintenance.$disconnect();
  });

  it('leaves forms, responses and drafts exactly as they were', async () => {
    expect((await rows(`select answers from "FormSubmission" where id = 's1'`))[0]!.answers).toEqual({ email: 'a@old.test', cv: FILE });
    expect((await rows(`select answers from "FormDraft" where id = 'd1'`))[0]!.answers).toEqual({ cv: FILE });
    expect((await rows(`select count(*)::int as n from "Form"`))[0]!.n).toBe(2);
  });

  it('adds the table, empty: uploads from before have no row (the reconcile finds their objects)', async () => {
    expect((await rows(`select count(*)::int as n from "FormUpload"`))[0]!.n).toBe(0);
    const columns = Object.fromEntries((await rows<{ column_name: string; is_nullable: string }>(`select column_name, is_nullable from information_schema.columns where table_name = 'FormUpload'`)).map((c) => [c.column_name, c.is_nullable]));
    expect(columns).toEqual({ id: 'NO', organizationId: 'NO', formId: 'NO', field: 'NO', storageKey: 'NO', name: 'NO', type: 'NO', size: 'NO', createdAt: 'NO' });
    const indexes = (await rows<{ indexname: string }>(`select indexname from pg_indexes where tablename = 'FormUpload'`)).map((i) => i.indexname).sort();
    expect(indexes).toEqual(['FormUpload_organizationId_createdAt_idx', 'FormUpload_organizationId_formId_idx', 'FormUpload_pkey', 'FormUpload_storageKey_key']);
  });

  it('holds its rules: one row per object, an environment that exists, and a default time', async () => {
    await db.$executeRawUnsafe(`insert into "FormUpload" (id, "organizationId", "formId", field, "storageKey", name, type, size) values ('u1', 'o1', 'f1', 'cv', 'o1/form-uploads/f1/u1/cv.pdf', 'cv.pdf', 'application/pdf', 9)`);
    expect((await rows(`select "createdAt" from "FormUpload" where id = 'u1'`))[0]!.createdAt).toBeInstanceOf(Date);
    await expect(db.$executeRawUnsafe(`insert into "FormUpload" (id, "organizationId", "formId", field, "storageKey", name, type, size) values ('u2', 'o1', 'f1', 'cv', 'o1/form-uploads/f1/u1/cv.pdf', 'cv.pdf', 'application/pdf', 9)`)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`insert into "FormUpload" (id, "organizationId", "formId", field, "storageKey", name, type, size) values ('u1', 'o1', 'f1', 'cv', 'o1/form-uploads/f1/u1b/cv.pdf', 'cv.pdf', 'application/pdf', 9)`)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`insert into "FormUpload" (id, "organizationId", "formId", field, "storageKey", name, type, size) values ('u3', 'nobody', 'f1', 'cv', 'k3', 'cv.pdf', 'application/pdf', 9)`)).rejects.toThrow();
  });

  it('keeps the rows of a deleted form, and lets them go with their environment', async () => {
    await db.$executeRawUnsafe(`insert into "FormUpload" (id, "organizationId", "formId", field, "storageKey", name, type, size) values ('u4', 'o2', 'gone', 'cv', 'o2/form-uploads/gone/u4/cv.pdf', 'cv.pdf', 'application/pdf', 9)`);
    await db.$executeRawUnsafe(`delete from "Form" where id = 'f1'`);
    expect((await rows(`select id from "FormUpload" where "formId" = 'f1'`)).map((r) => r.id)).toEqual(['u1']);
    await db.$executeRawUnsafe(`delete from "Organization" where id = 'o2'`);
    expect((await rows(`select count(*)::int as n from "FormUpload" where "organizationId" = 'o2'`))[0]!.n).toBe(0);
  });

  it('can be applied again without harm', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(`prisma/migrations/${MIGRATION}/migration.sql`, 'utf8');
    const statements = sql.split(';').map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
    for (const statement of statements.filter((s) => !s.startsWith('ALTER TABLE'))) await db.$executeRawUnsafe(statement);
    expect((await rows(`select count(*)::int as n from "FormUpload"`))[0]!.n).toBe(1);
  });

  it('leaves the database as the schema describes it', () => {
    const drift = execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'diff', '--from-url', scratchUrl.toString(), '--to-schema-datamodel', 'prisma/schema.prisma', '--exit-code'], { stdio: 'pipe' }).toString();
    expect(drift).toMatch(/No difference detected|empty/i);
  });
});
