/**
 * The shared authorization fixture (spec 065 §3.2, built in spec 051). Every feature's authorization test runs its
 * routes against this one matrix, so "right person, right tenant, right environment" is tested the same way
 * everywhere.
 *
 *   Tenants       A and B
 *   Environments  A-Dev, A-Prod, B-Dev   (one API organization each; `externalId` is the Admin environment id)
 *   Keys          a read and a write key per environment; in A-Dev also a revoked key, an expired key and a
 *                 rotated-in secondary key that is still valid
 *   People        super admin; A Owner; A Admin; A Editor (Viewer in A-Prod); A Viewer; B Owner; a signed-in user
 *                 with no memberships; the demo visitor (Viewer on A)
 *
 * People live in the Admin UI's database. The API meets them only as the signed headers the Admin UI's proxy adds
 * to a request made with the environment's write key, so `as(person, env)` returns exactly those headers, or null
 * when the proxy would have refused before calling the API (the Admin fixture tests that half).
 */
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { signActorIdentity, type ActorRole } from '../../src/shared/audit/actor-signature.js';

export const ACCESS_SECRET = 'access-fixture-provisioning-secret-0123456789';

export type EnvName = 'aDev' | 'aProd' | 'bDev';
export type PersonName = 'superAdmin' | 'aOwner' | 'aAdmin' | 'aEditor' | 'aViewer' | 'bOwner' | 'nobody' | 'demoVisitor';

export interface AccessEnvironment {
  name: EnvName;
  tenant: 'A' | 'B';
  /** API organization id */
  id: string;
  /** Admin environment id (`Organization.externalId`) */
  externalId: string;
  read: string;
  write: string;
}

export interface AccessPerson {
  name: PersonName;
  id: string;
  email: string;
  superAdmin: boolean;
  /** Effective role per environment (per-environment overrides applied); absent = no access */
  roles: Partial<Record<EnvName, ActorRole>>;
}

export const PEOPLE: Record<PersonName, AccessPerson> = {
  superAdmin: { name: 'superAdmin', id: 'usr_super', email: 'super@loomwork.test', superAdmin: true, roles: { aDev: 'OWNER', aProd: 'OWNER', bDev: 'OWNER' } },
  aOwner: { name: 'aOwner', id: 'usr_a_owner', email: 'owner@a.test', superAdmin: false, roles: { aDev: 'OWNER', aProd: 'OWNER' } },
  aAdmin: { name: 'aAdmin', id: 'usr_a_admin', email: 'admin@a.test', superAdmin: false, roles: { aDev: 'ADMIN', aProd: 'ADMIN' } },
  aEditor: { name: 'aEditor', id: 'usr_a_editor', email: 'editor@a.test', superAdmin: false, roles: { aDev: 'EDITOR', aProd: 'VIEWER' } },
  aViewer: { name: 'aViewer', id: 'usr_a_viewer', email: 'viewer@a.test', superAdmin: false, roles: { aDev: 'VIEWER', aProd: 'VIEWER' } },
  bOwner: { name: 'bOwner', id: 'usr_b_owner', email: 'owner@b.test', superAdmin: false, roles: { bDev: 'OWNER' } },
  nobody: { name: 'nobody', id: 'usr_nobody', email: 'nobody@elsewhere.test', superAdmin: false, roles: {} },
  demoVisitor: { name: 'demoVisitor', id: 'usr_demo', email: 'demo@loomwork.test', superAdmin: false, roles: { aDev: 'VIEWER', aProd: 'VIEWER' } },
};

export interface AccessFixture {
  env: Record<EnvName, AccessEnvironment>;
  people: typeof PEOPLE;
  keys: {
    /** A key that was deleted (revoked) */
    revoked: string;
    /** A key past its expiry */
    expired: string;
    /** A-Dev's secondary write key after a rotation: valid until it expires or is promoted */
    rotated: string;
  };
  /** `Authorization` for a bare key */
  bearer: (key: string) => Record<string, string>;
  /**
   * The headers the Admin UI proxy sends for this person in this environment, or null when the person has no role
   * there and the proxy never calls the API.
   */
  as: (person: PersonName, env: EnvName) => Record<string, string> | null;
  /** The same, signed for `env` but sent with another environment's write key (a replay across environments). */
  replay: (person: PersonName, signedFor: EnvName, sentTo: EnvName) => Record<string, string>;
  /** A person with another role than the fixture gives them: as the Admin UI signs after their role was changed. */
  asRole: (person: PersonName, env: EnvName, role: ActorRole) => Record<string, string>;
}

async function key(organizationId: string, type: 'READ' | 'WRITE', name: string, expiresAt?: Date): Promise<string> {
  const token = generateApiToken(type);
  await prisma.apiToken.create({
    data: { name, token: hashToken(token), tokenPrefix: token.slice(0, 12), type, organizationId, ...(expiresAt && { expiresAt }) },
  });
  return token;
}

async function environment(name: EnvName, tenant: 'A' | 'B', slug: string): Promise<AccessEnvironment> {
  const externalId = `env_${slug.replace(/-/g, '_')}`;
  const org = await prisma.organization.create({
    data: { name: `Tenant ${tenant} ${slug}`, slug, externalId, tenantExternalId: `tenant_${tenant.toLowerCase()}` },
  });
  return { name, tenant, id: org.id, externalId, read: await key(org.id, 'READ', 'read'), write: await key(org.id, 'WRITE', 'write') };
}

/** Build the matrix in the (test) database. Call in `beforeEach`: the database is emptied between tests. */
export async function createAccessFixture(): Promise<AccessFixture> {
  process.env.PROVISIONING_SECRET = ACCESS_SECRET;
  const env = {
    aDev: await environment('aDev', 'A', 'a-dev'),
    aProd: await environment('aProd', 'A', 'a-prod'),
    bDev: await environment('bDev', 'B', 'b-dev'),
  };

  const revoked = await key(env.aDev.id, 'WRITE', 'revoked');
  await prisma.apiToken.delete({ where: { token: hashToken(revoked) } });
  const expired = await key(env.aDev.id, 'WRITE', 'expired', new Date(Date.now() - 60_000));
  const rotated = await key(env.aDev.id, 'WRITE', 'secondary', new Date(Date.now() + 24 * 3600_000));

  const bearer = (k: string) => ({ Authorization: `Bearer ${k}` });
  const signed = (person: AccessPerson, role: ActorRole, signedFor: AccessEnvironment, sentTo: AccessEnvironment) => ({
    ...bearer(sentTo.write),
    'X-Loomwork-Actor': person.email,
    'X-Loomwork-Actor-Id': person.id,
    'X-Loomwork-Actor-Role': role,
    ...(person.superAdmin && { 'X-Loomwork-Actor-Super': '1' }),
    'X-Loomwork-Actor-Signature': signActorIdentity(
      { email: person.email, id: person.id, role, superAdmin: person.superAdmin, environment: signedFor.externalId },
      ACCESS_SECRET
    ),
  });

  return {
    env,
    people: PEOPLE,
    keys: { revoked, expired, rotated },
    bearer,
    as: (person, e) => {
      const p = PEOPLE[person];
      const role = p.roles[e];
      return role ? signed(p, role, env[e], env[e]) : null;
    },
    replay: (person, signedFor, sentTo) => {
      const p = PEOPLE[person];
      return signed(p, p.roles[signedFor] ?? 'OWNER', env[signedFor], env[sentTo]);
    },
    asRole: (person, e, role) => signed(PEOPLE[person], role, env[e], env[e]),
  };
}

/** Run a test body as if in production, where unsigned names are never believed. */
export async function inProduction<T>(body: () => Promise<T>): Promise<T> {
  const before = { NODE_ENV: process.env.NODE_ENV, COMMERCE_SECRET_KEY: process.env.COMMERCE_SECRET_KEY };
  process.env.NODE_ENV = 'production';
  // Production refuses to run without its own secrets; a test-only value stands in (never a real one)
  process.env.COMMERCE_SECRET_KEY ??= 'access-fixture-commerce-secret-0123456789abcdef';
  try {
    return await body();
  } finally {
    process.env.NODE_ENV = before.NODE_ENV;
    if (before.COMMERCE_SECRET_KEY === undefined) delete process.env.COMMERCE_SECRET_KEY;
  }
}

/** A three-stage review workflow that uses the fixture's people: Editors and Admins, then one named Admin, then the Owner role. */
export const REVIEW_PIPELINE = {
  name: 'Editorial',
  content_types: ['page', 'post'],
  is_default: true,
  stages: [
    { id: 'editorial', name: 'Editorial review', order: 1, assignable_roles: ['EDITOR', 'ADMIN'], actions: [{ action: 'approve' }, { action: 'request_changes' }, { action: 'reject', require_comment: true }], can_skip: true, skip_roles: ['ADMIN'] },
    { id: 'legal', name: 'Legal review', order: 2, assignable_roles: ['ADMIN'], specific_assignees: ['usr_a_admin'], actions: [{ action: 'approve' }, { action: 'request_changes', next_stage_id: 'editorial' }] },
    { id: 'final', name: 'Final sign-off', order: 3, assignable_roles: ['OWNER'], auto_assign_role: 'OWNER', actions: [{ action: 'approve' }, { action: 'reject' }], is_final: true },
  ],
};
