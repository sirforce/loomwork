/**
 * The shared access fixture (tests/fixtures/access.ts) with what two-factor sign-in needs (spec 069): which
 * tenant requires it, who has it, sessions and whether each has passed its second factor. A small in-memory
 * stand-in for the Prisma client, shaped by the queries the code under test makes.
 */
import { vi } from 'vitest';
import { ENVIRONMENTS, PEOPLE, type PersonName } from './access';

export const TENANTS = {
  tenant_a: { id: 'tenant_a', slug: 'acme', name: 'Acme' },
  tenant_b: { id: 'tenant_b', slug: 'bravo', name: 'Bravo' },
} as const;
type TenantId = keyof typeof TENANTS;

interface SessionRow {
  id: string;
  token: string;
  userId: string;
  expiresAt: Date;
  twoFactorVerifiedAt: Date | null;
  activeTenantId: string | null;
  activeEnvironmentId: string | null;
}

export function twoFactorWorld() {
  const requiring = new Set<string>();
  const enrolled = new Set<string>();
  const sessions: SessionRow[] = [];
  const factors: Array<{ userId: string; backupCodes: string; verified: boolean }> = [];
  const usedCodes: Array<{ userId: string }> = [];
  const audit: Array<Record<string, unknown>> = [];
  const mail: Array<{ kind: string; to: string }> = [];
  const person = (id: string | undefined) => Object.values(PEOPLE).find((p) => p.id === id) ?? null;
  const tenantRow = (id: string | undefined) => {
    const t = id ? TENANTS[id as TenantId] : undefined;
    return t ? { ...t, requireTwoFactor: requiring.has(t.id) } : null;
  };
  const userRow = (id: string | undefined) => {
    const p = person(id);
    return p ? { id: p.id, email: p.email, name: null, isSuperAdmin: p.isSuperAdmin, isDemoVisitor: p.isDemoVisitor, twoFactorEnabled: enrolled.has(p.id) } : null;
  };

  let n = 0;
  /** A session of a person; `verified` says whether it has passed the second factor */
  function signIn(name: PersonName, options: { verified?: boolean; activeTenant?: TenantId | null; expired?: boolean } = {}) {
    const p = PEOPLE[name];
    const tenantId = options.activeTenant === undefined ? ((Object.keys(p.memberships)[0] as TenantId | undefined) ?? null) : options.activeTenant;
    const row: SessionRow = {
      id: `sess_${++n}`,
      token: `token${String(n).padStart(8, '0')}${name}`,
      userId: p.id,
      expiresAt: new Date(Date.now() + (options.expired ? -1000 : 3_600_000)),
      twoFactorVerifiedAt: options.verified ? new Date() : null,
      activeTenantId: tenantId,
      activeEnvironmentId: tenantId ? (Object.values(ENVIRONMENTS).find((e) => e.tenantId === tenantId)?.id ?? null) : null,
    };
    sessions.push(row);
    return row;
  }

  const prisma = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => userRow(where.id)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { twoFactorEnabled?: boolean } }) => {
        if (data.twoFactorEnabled === false) enrolled.delete(where.id);
        if (data.twoFactorEnabled === true) enrolled.add(where.id);
        return userRow(where.id);
      }),
    },
    session: {
      findUnique: vi.fn(async ({ where }: { where: { token: string } }) => {
        const s = sessions.find((x) => x.token === where.token);
        return s ? { ...s, user: userRow(s.userId)!, tenant: tenantRow(s.activeTenantId ?? undefined) } : null;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id?: string; userId?: string } }) => sessions.find((x) => (!where.id || x.id === where.id) && (!where.userId || x.userId === where.userId)) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<SessionRow> }) => Object.assign(sessions.find((x) => x.id === where.id)!, data)),
      updateMany: vi.fn(async ({ where, data }: { where: { token?: string; id?: string }; data: Partial<SessionRow> }) => {
        const hit = sessions.filter((x) => (!where.token || x.token === where.token) && (!where.id || x.id === where.id));
        hit.forEach((x) => Object.assign(x, data));
        return { count: hit.length };
      }),
      deleteMany: vi.fn(async ({ where }: { where: { userId: string; token?: { not: string } } }) => {
        const gone = sessions.filter((x) => x.userId === where.userId && (!where.token || x.token !== where.token.not));
        for (const g of gone) sessions.splice(sessions.indexOf(g), 1);
        return { count: gone.length };
      }),
    },
    tenant: {
      findFirst: vi.fn(async ({ where }: { where: { id?: string; slug?: string } }) => tenantRow(where.id ?? Object.values(TENANTS).find((t) => t.slug === where.slug)?.id)),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => tenantRow(where.id)),
      findMany: vi.fn(async ({ where }: { where: { members?: { some?: { userId?: string } } } }) => {
        const p = person(where.members?.some?.userId);
        return Object.values(TENANTS).filter((t) => requiring.has(t.id) && p?.memberships[t.id]).map((t) => ({ name: t.name }));
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { requireTwoFactor: boolean } }) => {
        if (data.requireTwoFactor) requiring.add(where.id);
        else requiring.delete(where.id);
        return tenantRow(where.id);
      }),
    },
    environment: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const e = Object.values(ENVIRONMENTS).find((x) => x.id === where.id);
        return e ? { ...e, tenant: tenantRow(e.tenantId)! } : null;
      }),
      findMany: vi.fn(async ({ where }: { where: { tenantId: string } }) => Object.values(ENVIRONMENTS).filter((e) => e.tenantId === where.tenantId).map((e, i) => ({ id: e.id, type: 'DEVELOPMENT', isDefault: i === 0 }))),
    },
    tenantMember: {
      findFirst: vi.fn(async ({ where }: { where: { tenantId?: string; userId: string } }) => {
        const p = person(where.userId);
        const tenantId = where.tenantId ?? Object.keys(p?.memberships ?? {})[0];
        const role = tenantId ? p?.memberships[tenantId] : undefined;
        return role ? { role, tenantId } : null;
      }),
      findUnique: vi.fn(async ({ where }: { where: { userId_tenantId: { userId: string; tenantId: string } } }) => {
        const role = person(where.userId_tenantId.userId)?.memberships[where.userId_tenantId.tenantId];
        return role ? { role, environmentAccess: [] } : null;
      }),
      count: vi.fn(async ({ where }: { where: { tenantId: string; user?: { twoFactorEnabled?: boolean } } }) =>
        Object.values(PEOPLE).filter((p) => p.memberships[where.tenantId] && (!where.user?.twoFactorEnabled || enrolled.has(p.id))).length),
    },
    twoFactor: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string } }) => factors.find((f) => f.userId === where.userId) ?? null),
      deleteMany: vi.fn(async ({ where }: { where: { userId: string } }) => {
        const gone = factors.filter((f) => f.userId === where.userId);
        for (const g of gone) factors.splice(factors.indexOf(g), 1);
        return { count: gone.length };
      }),
    },
    twoFactorUsedCode: { deleteMany: vi.fn(async () => ({ count: usedCodes.splice(0).length })) },
    account: { findFirst: vi.fn(async ({ where }: { where: { userId: string } }) => (where.userId === PEOPLE.nobody.id ? null : { id: 'acc' })) },
    $transaction: vi.fn(async (work: Array<Promise<unknown>>) => Promise.all(work)),
  };

  return {
    prisma,
    sessions,
    factors,
    audit,
    mail,
    signIn,
    /** A tenant requires two-factor sign-in of its members */
    require: (tenantId: TenantId, on = true) => (on ? requiring.add(tenantId) : requiring.delete(tenantId)),
    requires: (tenantId: TenantId) => requiring.has(tenantId),
    /** A person has two-factor on, with ten backup codes */
    enrol: (name: PersonName) => {
      enrolled.add(PEOPLE[name].id);
      factors.push({ userId: PEOPLE[name].id, backupCodes: JSON.stringify(Array.from({ length: 10 }, (_, i) => `h1:${i}`)), verified: true });
    },
    isEnrolled: (name: PersonName) => enrolled.has(PEOPLE[name].id),
    reset: () => {
      requiring.clear();
      enrolled.clear();
      sessions.length = 0;
      factors.length = 0;
      audit.length = 0;
      mail.length = 0;
    },
  };
}
