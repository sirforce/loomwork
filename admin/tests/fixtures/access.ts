/**
 * The shared authorization fixture, Admin UI side (handoff 065 §3.2, built in spec 051). The same tenants,
 * environments and people as `api/tests/db/access-fixture.ts`, with the same ids, as they are stored here:
 * memberships with a tenant role, and per-environment overrides.
 *
 *   Tenants       A and B
 *   Environments  A-Dev, A-Prod, B-Dev
 *   People        super admin; A Owner; A Admin; A Editor (overridden to Viewer in A-Prod); A Viewer; B Owner (no
 *                 role in A); a signed-in user with no memberships; the demo visitor (Viewer on A)
 *
 * `accessPrisma()` answers the two lookups the permission code makes, from this data, so tests run the real
 * `checkPermission` / `holdsRole` against it.
 */
import { vi } from 'vitest';

export type Role = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';
export type EnvName = 'aDev' | 'aProd' | 'bDev';
export type PersonName = 'superAdmin' | 'aOwner' | 'aAdmin' | 'aEditor' | 'aViewer' | 'bOwner' | 'nobody' | 'demoVisitor';
export const ROLES: Role[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];
export const ENV_NAMES: EnvName[] = ['aDev', 'aProd', 'bDev'];
export const PERSON_NAMES: PersonName[] = ['superAdmin', 'aOwner', 'aAdmin', 'aEditor', 'aViewer', 'bOwner', 'nobody', 'demoVisitor'];

export const ENVIRONMENTS: Record<EnvName, { id: string; tenantId: string }> = {
  aDev: { id: 'env_a_dev', tenantId: 'tenant_a' },
  aProd: { id: 'env_a_prod', tenantId: 'tenant_a' },
  bDev: { id: 'env_b_dev', tenantId: 'tenant_b' },
};

export interface Person {
  id: string;
  email: string;
  isSuperAdmin: boolean;
  isDemoVisitor: boolean;
  /** Tenant role by tenant id */
  memberships: Record<string, Role>;
  /** Per-environment override by environment id */
  overrides: Record<string, Role>;
}

const person = (id: string, email: string, memberships: Record<string, Role> = {}, extra: Partial<Person> = {}): Person => ({
  id, email, isSuperAdmin: false, isDemoVisitor: false, memberships, overrides: {}, ...extra,
});

export const PEOPLE: Record<PersonName, Person> = {
  superAdmin: person('usr_super', 'super@loomwork.test', {}, { isSuperAdmin: true }),
  aOwner: person('usr_a_owner', 'owner@a.test', { tenant_a: 'OWNER' }),
  aAdmin: person('usr_a_admin', 'admin@a.test', { tenant_a: 'ADMIN' }),
  aEditor: person('usr_a_editor', 'editor@a.test', { tenant_a: 'EDITOR' }, { overrides: { env_a_prod: 'VIEWER' } }),
  aViewer: person('usr_a_viewer', 'viewer@a.test', { tenant_a: 'VIEWER' }),
  bOwner: person('usr_b_owner', 'owner@b.test', { tenant_b: 'OWNER' }),
  nobody: person('usr_nobody', 'nobody@elsewhere.test'),
  demoVisitor: person('usr_demo', 'demo@loomwork.test', { tenant_a: 'VIEWER' }, { isDemoVisitor: true }),
};

/** The role each person really holds in each environment (null = none). Super admins act as Owner everywhere. */
export function effectiveRole(name: PersonName, env: EnvName): Role | null {
  const p = PEOPLE[name];
  if (p.isSuperAdmin) return 'OWNER';
  const { id, tenantId } = ENVIRONMENTS[env];
  return p.overrides[id] ?? p.memberships[tenantId] ?? null;
}

export const holds = (role: Role | null, minimum: Role) => role !== null && ROLES.indexOf(role) >= ROLES.indexOf(minimum);

const byId = (id: string | undefined) => Object.values(PEOPLE).find((p) => p.id === id) ?? null;

/** A stand-in for the Prisma client: users, and memberships with their per-environment overrides. */
export function accessPrisma() {
  return {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
        const p = byId(where.id);
        return p ? { id: p.id, email: p.email, isSuperAdmin: p.isSuperAdmin, isDemoVisitor: p.isDemoVisitor } : null;
      }),
      findMany: vi.fn(async ({ where }: { where: { email?: { in?: string[] } } }) => {
        const wanted = (where.email?.in ?? []).map((e) => e.toLowerCase());
        return Object.values(PEOPLE).filter((p) => wanted.includes(p.email.toLowerCase())).map((p) => ({ id: p.id, email: p.email }));
      }),
    },
    tenantMember: {
      findUnique: vi.fn(async ({ where, include }: { where: { userId_tenantId: { userId: string; tenantId: string } }; include?: { environmentAccess?: { where?: { environmentId?: string } } } }) => {
        const { userId, tenantId } = where.userId_tenantId;
        const p = byId(userId);
        const role = p?.memberships[tenantId];
        if (!p || !role) return null;
        const environmentId = include?.environmentAccess?.where?.environmentId;
        const override = environmentId && Object.values(ENVIRONMENTS).some((e) => e.id === environmentId && e.tenantId === tenantId) ? p.overrides[environmentId] : undefined;
        return { id: `member_${userId}_${tenantId}`, userId, tenantId, role, environmentAccess: override ? [{ environmentId, role: override }] : [] };
      }),
      findFirst: vi.fn(async () => null),
      // The members of a tenant, each with their role and any override for one environment (lib/reviewers.ts)
      findMany: vi.fn(async ({ where, select }: { where?: { tenantId?: string }; select?: { environmentAccess?: { where?: { environmentId?: string } } } } = {}) => {
        if (!where?.tenantId) return [];
        const environmentId = select?.environmentAccess?.where?.environmentId;
        return Object.values(PEOPLE)
          .filter((p) => p.memberships[where.tenantId!])
          .map((p) => ({ role: p.memberships[where.tenantId!], user: { email: p.email }, environmentAccess: environmentId && p.overrides[environmentId] ? [{ role: p.overrides[environmentId] }] : [] }));
      }),
    },
    environment: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => Object.values(ENVIRONMENTS).find((e) => e.id === where.id) ?? null),
    },
    session: { findFirst: vi.fn(async () => null) },
  };
}
