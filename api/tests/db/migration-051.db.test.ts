/**
 * The actor_identities migration (spec 051) on a database at the commit before it, with rows in every table it
 * changes: nothing a row said about who did something is lost, the old columns and constraints are gone, and
 * the new rules hold. Uses its own scratch database (its name ends in "_test"), dropped afterwards.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL, assertTestDatabaseUrl } from './url.js';

const MIGRATION = '20261228000000_actor_identities';
const scratchUrl = new URL(TEST_DATABASE_URL);
scratchUrl.pathname = `/${assertTestDatabaseUrl(TEST_DATABASE_URL).replace(/_test$/, '')}_mig051_test`;
const SCRATCH = assertTestDatabaseUrl(scratchUrl.toString());

const maintenanceUrl = new URL(TEST_DATABASE_URL);
maintenanceUrl.pathname = '/postgres';

const deploy = (schema: string) =>
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', schema], { env: { ...process.env, DATABASE_URL: scratchUrl.toString() }, stdio: 'pipe' }).toString();

describe('migration: actor identities, on a database with rows', () => {
  let db: PrismaClient;
  let before: string;
  const one = async <T = Record<string, any>>(sql: string): Promise<T> => (await db.$queryRawUnsafe<T[]>(sql))[0]!;
  const columns = async (table: string) => (await db.$queryRawUnsafe<{ column_name: string }[]>(`select column_name from information_schema.columns where table_name = '${table}'`)).map((c) => c.column_name);

  beforeAll(async () => {
    const maintenance = new PrismaClient({ datasourceUrl: maintenanceUrl.toString() });
    await maintenance.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
    await maintenance.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH}"`);
    await maintenance.$disconnect();

    // The schema as it was one commit ago: every migration but this one
    before = mkdtempSync(join(tmpdir(), 'loomwork-mig051-'));
    cpSync('prisma/schema.prisma', join(before, 'schema.prisma'));
    cpSync('prisma/migrations', join(before, 'migrations'), { recursive: true });
    rmSync(join(before, 'migrations', MIGRATION), { recursive: true });
    deploy(join(before, 'schema.prisma'));

    db = new PrismaClient({ datasourceUrl: scratchUrl.toString() });
    const now = `'2026-12-01 10:00:00'`;
    for (const sql of [
      `insert into "Organization" (id, name, slug, "updatedAt") values ('o1', 'Old', 'old', ${now})`,
      `insert into "User" (id, email, "organizationId", "updatedAt", name, password) values ('u1', 'ana@old.test', 'o1', ${now}, 'Ana', 'x')`,
      `insert into "WorkflowDefinition" (id, "organizationId", name, stages, "updatedAt") values ('w1', 'o1', 'Review', '[{"id":"s1","name":"One","order":1}]', ${now})`,
      `insert into "WorkflowInstance" (id, "organizationId", "contentType", "contentId", "workflowId", "currentStageId", status, "assignedToId", "startedAt") values ('i1', 'o1', 'PAGE', 'p1', 'w1', 's1', 'IN_PROGRESS', 'u1', '2026-11-30 08:00:00')`,
      `insert into "WorkflowInstance" (id, "organizationId", "contentType", "contentId", "workflowId", "currentStageId", status) values ('i2', 'o1', 'PAGE', 'p2', 'w1', 's1', 'APPROVED')`,
      `insert into "WorkflowHistory" (id, "instanceId", "toStageId", action, "actorId", comment) values ('h1', 'i1', 's1', 'SUBMIT', 'u1', 'Started')`,
      `insert into "PreviewLink" (id, "organizationId", "contentType", "contentId", "accessType", token, "createdById", password) values ('l1', 'o1', 'PAGE', 'p1', 'EMAIL_ALLOWLIST', 'tok-old', 'u1', 'typed-in-clear')`,
      `insert into "PreviewView" (id, "previewLinkId", "viewerUserId", "viewerIp", "viewerEmail") values ('v1', 'l1', 'u1', '203.0.113.5', 'ana@old.test')`,
      `insert into "PreviewView" (id, "previewLinkId", "viewerIp") values ('v2', 'l1', '203.0.113.6')`,
      `insert into "PreviewVerificationCode" (id, "previewLinkId", email, code, "expiresAt") values ('c1', 'l1', 'r@old.test', '123456', '2030-01-01')`,
      `insert into "BulkOperation" (id, "organizationId", operation, "contentType", "totalItems", "createdById") values ('b1', 'o1', 'PUBLISH', 'PAGE', 3, 'u1')`,
    ]) await db.$executeRawUnsafe(sql);

    expect(deploy('prisma/schema.prisma')).toContain(MIGRATION);
  }, 120_000);

  afterAll(async () => {
    await db?.$disconnect();
    if (before) rmSync(before, { recursive: true, force: true });
    const maintenance = new PrismaClient({ datasourceUrl: maintenanceUrl.toString() });
    await maintenance.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
    await maintenance.$disconnect();
  });

  it('keeps who did what, as stored actors', async () => {
    const person = { type: 'admin_user', id: 'u1', email: 'ana@old.test' };
    expect((await one(`select actor, comment from "WorkflowHistory" where id = 'h1'`))).toEqual({ actor: person, comment: 'Started' });
    expect((await one(`select "createdBy" from "PreviewLink" where id = 'l1'`)).createdBy).toEqual(person);
    // A password that was stored as typed is gone; the link stays protected (nothing matches) until it gets a new one
    expect(await one(`select password, "passwordFailures", "passwordLockedUntil" from "PreviewLink" where id = 'l1'`)).toEqual({ password: '!', passwordFailures: 0, passwordLockedUntil: null });
    expect((await one(`select "createdBy", "totalItems" from "BulkOperation" where id = 'b1'`))).toEqual({ createdBy: person, totalItems: 3 });
    expect((await one(`select viewer, "viewerEmail" from "PreviewView" where id = 'v1'`))).toEqual({ viewer: person, viewerEmail: 'ana@old.test' });
    expect((await one(`select viewer from "PreviewView" where id = 'v2'`)).viewer).toBeNull();
  });

  it('keeps assignments, and fills what is new from what was there', async () => {
    const i1 = await one(`select "assignedTo", "assignedToId", "startedBy", "startedAt", "stageEnteredAt", "changesRequested" from "WorkflowInstance" where id = 'i1'`);
    expect(i1).toMatchObject({ assignedTo: { id: 'u1', email: 'ana@old.test' }, assignedToId: 'u1', startedBy: { type: 'system', id: 'unknown' }, changesRequested: false });
    expect(i1.stageEnteredAt).toEqual(i1.startedAt);
    expect((await one(`select "assignedTo", "assignedToId" from "WorkflowInstance" where id = 'i2'`))).toEqual({ assignedTo: null, assignedToId: null });
  });

  it('removes the old columns, the links to the API user table, viewer addresses and codes in clear', async () => {
    expect(await columns('WorkflowHistory')).not.toContain('actorId');
    expect(await columns('PreviewLink')).not.toContain('createdById');
    expect(await columns('BulkOperation')).not.toContain('createdById');
    const view = await columns('PreviewView');
    expect(view).not.toContain('viewerUserId');
    expect(view).not.toContain('viewerIp');
    const code = await columns('PreviewVerificationCode');
    expect(code).toEqual(expect.arrayContaining(['codeHash', 'attempts']));
    expect(code).not.toContain('code');
    expect((await one<{ n: bigint }>(`select count(*) as n from "PreviewVerificationCode"`)).n).toBe(0n);

    const fks = await db.$queryRawUnsafe<{ conname: string }[]>(`select conname from pg_constraint where contype = 'f' and confrelid = '"User"'::regclass`);
    expect(fks.map((f) => f.conname).filter((n) => /Workflow|Preview|Bulk/.test(n))).toEqual([]);
    // The API's own users are untouched (legacy sign-in still reads them)
    expect((await one(`select email from "User" where id = 'u1'`)).email).toBe('ana@old.test');
  });

  it('allows one review in progress per item, and any number of finished ones', async () => {
    const insert = (id: string, content: string, status: string) =>
      db.$executeRawUnsafe(`insert into "WorkflowInstance" (id, "organizationId", "contentType", "contentId", "workflowId", "currentStageId", status) values ('${id}', 'o1', 'PAGE', '${content}', 'w1', 's1', '${status}')`);
    await expect(insert('i3', 'p1', 'IN_PROGRESS')).rejects.toThrow(/23505/);
    await insert('i4', 'p2', 'REJECTED');
    await insert('i5', 'p2', 'IN_PROGRESS');
    expect((await one<{ n: bigint }>(`select count(*) as n from "WorkflowInstance" where "contentId" = 'p2'`)).n).toBe(3n);
  });

  it('adds the event for "all workflow events", and applying it again changes nothing', async () => {
    const values = await db.$queryRawUnsafe<{ v: string }[]>(`select unnest(enum_range(null::"WebhookEvent"))::text as v`);
    expect(values.map((r) => r.v)).toContain('WORKFLOW_ALL');
    expect(deploy('prisma/schema.prisma')).toMatch(/No pending migrations/);
  });
});
