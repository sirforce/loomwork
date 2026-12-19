/**
 * Spec 069: the routes around two-factor sign-in. The tenant's policy (who may read it, who may change it), a
 * super admin's reset, turning one's own off, and one's own status, on the shared authorization fixture.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const ctx = vi.hoisted(() => ({
  world: null as unknown,
  who: null as string | null,
  token: null as string | null,
  code: { totp: '123456', backup: 'abcde-12345', locked: false, asked: [] as Array<{ kind: string; code: string }> },
}));

vi.mock('@/lib/db', async () => {
  const { twoFactorWorld } = await import('../../fixtures/two-factor');
  ctx.world = twoFactorWorld();
  return { prisma: (ctx.world as ReturnType<typeof twoFactorWorld>).prisma };
});
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('@/lib/auth', async () => {
  const { PEOPLE } = await import('../../fixtures/access');
  const check = (kind: 'totp' | 'backup') => vi.fn(async ({ body }: { body: { code: string } }) => {
    ctx.code.asked.push({ kind, code: body.code });
    if (ctx.code.locked) throw Object.assign(new Error('locked'), { statusCode: 429 });
    if (body.code !== ctx.code[kind]) throw Object.assign(new Error('invalid'), { statusCode: 401 });
    return { token: ctx.token };
  });
  return {
    auth: {
      api: {
        getSession: vi.fn(async () => {
          const p = ctx.who ? PEOPLE[ctx.who as keyof typeof PEOPLE] : null;
          return p ? { user: { id: p.id, email: p.email }, session: { id: 's', token: ctx.token } } : null;
        }),
        verifyTOTP: check('totp'),
        verifyBackupCode: check('backup'),
      },
    },
  };
});
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn(async (entry: Record<string, unknown>) => void (ctx.world as { audit: unknown[] }).audit.push(entry)) }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn(async (m: { kind: string; to: string }) => void (ctx.world as { mail: unknown[] }).mail.push({ kind: m.kind, to: m.to })) }));

import { PERSON_NAMES, PEOPLE, type PersonName } from '../../fixtures/access';
import type { twoFactorWorld } from '../../fixtures/two-factor';
import { GET as readPolicy, PUT as writePolicy } from '@/app/api/tenants/[tenantId]/two-factor/route';
import { POST as reset } from '@/app/api/admin/users/[id]/two-factor/reset/route';
import { POST as disable } from '@/app/api/two-factor/disable/route';
import { GET as status } from '@/app/api/two-factor/route';

const w = () => ctx.world as ReturnType<typeof twoFactorWorld>;
const as = (name: PersonName | null, options: { verified?: boolean } = {}) => {
  ctx.who = name;
  ctx.token = name ? w().signIn(name, { verified: options.verified ?? true }).token : null;
};
const put = (tenantId: string, body: unknown) =>
  writePolicy(new NextRequest(`http://localhost:3801/api/tenants/${tenantId}/two-factor`, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ tenantId }) });
const get = (tenantId: string) => readPolicy(new NextRequest(`http://localhost:3801/api/tenants/${tenantId}/two-factor`), { params: Promise.resolve({ tenantId }) });
const actions = () => w().audit.map((a) => `${String(a.action)}${a.outcome === 'DENIED' ? ' (denied)' : a.outcome === 'FAILURE' ? ' (failed)' : ''}`);

beforeEach(() => {
  w().reset();
  ctx.code.locked = false;
  ctx.code.asked.length = 0;
  vi.unstubAllEnvs();
});

describe('a tenant\'s policy', () => {
  /** Tenant A: who may read the policy, who may change it */
  const expected: Record<PersonName, { read: number; write: number }> = {
    superAdmin: { read: 200, write: 200 },
    aOwner: { read: 200, write: 200 },
    aAdmin: { read: 200, write: 403 },
    aEditor: { read: 403, write: 403 },
    aViewer: { read: 403, write: 403 },
    bOwner: { read: 403, write: 403 },
    nobody: { read: 403, write: 403 },
    demoVisitor: { read: 403, write: 403 },
  };

  it.each(PERSON_NAMES)('%s', async (name: PersonName) => {
    as(name);
    expect((await get('tenant_a')).status).toBe(expected[name].read);
    const res = await put('tenant_a', { required: true });
    expect(res.status).toBe(expected[name].write);
    expect(w().requires('tenant_a')).toBe(expected[name].write === 200);
    // The other tenant is untouched, whoever asked
    expect(w().requires('tenant_b')).toBe(false);
    if (expected[name].write === 200) expect(w().audit.at(-1)).toMatchObject({ action: 'tenant.two_factor.required_changed', tenantId: 'tenant_a', metadata: { from: false, to: true } });
    else expect(actions()).toEqual(['tenant.two_factor.required_change_denied (denied)']);
  });

  it('nobody signed in: 401, and nothing changes', async () => {
    as(null);
    expect((await get('tenant_a')).status).toBe(401);
    expect((await put('tenant_a', { required: true })).status).toBe(401);
    expect(w().requires('tenant_a')).toBe(false);
  });

  it('takes true or false, and says how many members have it', async () => {
    as('aOwner');
    for (const bad of [{}, { required: 'yes' }, { required: 1 }, { required: null }]) expect((await put('tenant_a', bad)).status).toBe(400);
    expect((await put('tenant_nope', { required: true })).status).toBe(403);
    as('superAdmin');
    expect((await put('tenant_nope', { required: true })).status).toBe(404);
    w().enrol('aAdmin');
    as('aAdmin');
    expect(await (await get('tenant_a')).json()).toEqual({ required: false, canEdit: false, members: { total: 5, enrolled: 1 } });
    as('aOwner');
    await put('tenant_a', { required: true });
    expect(await (await get('tenant_a')).json()).toMatchObject({ required: true, canEdit: true });
    expect((await put('tenant_a', { required: false })).status).toBe(200);
    expect(w().requires('tenant_a')).toBe(false);
  });
});

describe('a super admin resets someone\'s two-factor', () => {
  const resetOf = (name: PersonName) => reset(new NextRequest(`http://localhost:3801/api/admin/users/${PEOPLE[name].id}/two-factor/reset`, { method: 'POST' }), { params: Promise.resolve({ id: PEOPLE[name].id }) });

  it.each(PERSON_NAMES.filter((n) => n !== 'superAdmin'))('%s cannot', async (name: PersonName) => {
    w().enrol('aEditor');
    as(name);
    expect((await resetOf('aEditor')).status).toBe(403);
    expect(w().isEnrolled('aEditor')).toBe(true);
    expect(actions()).toEqual(['auth.two_factor.reset_denied (denied)']);
    expect(w().mail).toEqual([]);
  });

  it('turns it off, ends every session of that person, emails them and records it', async () => {
    w().enrol('aEditor');
    const theirs = [w().signIn('aEditor', { verified: true }), w().signIn('aEditor', { verified: true })];
    const other = w().signIn('aAdmin');
    as('superAdmin');
    const res = await resetOf('aEditor');
    expect(await res.json()).toEqual({ reset: true, sessionsEnded: 2 });
    expect(w().isEnrolled('aEditor')).toBe(false);
    expect(w().factors).toEqual([]);
    expect(w().sessions.some((s) => theirs.some((t) => t.id === s.id))).toBe(false);
    expect(w().sessions.some((s) => s.id === other.id)).toBe(true);
    await vi.waitFor(() => expect(w().mail).toEqual([{ kind: 'two_factor_reset', to: 'editor@a.test' }]));
    expect(w().audit.at(-1)).toMatchObject({ action: 'auth.two_factor.reset', resourceId: PEOPLE.aEditor.id, resourceName: 'editor@a.test', metadata: { wasEnabled: true, sessionsEnded: 2 } });
  });

  it('not their own (that needs a code), not someone who does not exist, not signed out', async () => {
    w().enrol('superAdmin');
    as('superAdmin');
    expect((await resetOf('superAdmin')).status).toBe(400);
    expect(w().isEnrolled('superAdmin')).toBe(true);
    expect((await reset(new NextRequest('http://localhost:3801/api/admin/users/usr_none/two-factor/reset', { method: 'POST' }), { params: Promise.resolve({ id: 'usr_none' }) })).status).toBe(404);
    as(null);
    expect((await resetOf('aEditor')).status).toBe(401);
  });
});

describe('turning one\'s own off', () => {
  const off = (body: unknown) => disable(new NextRequest('http://localhost:3801/api/two-factor/disable', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

  it('needs a current code: none, or a wrong one, changes nothing', async () => {
    w().enrol('aEditor');
    as('aEditor');
    expect((await off({})).status).toBe(400);
    expect((await off({ code: 'x'.repeat(41) })).status).toBe(400);
    const wrong = await off({ code: '000000' });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ code: 'INVALID_CODE' });
    expect(w().isEnrolled('aEditor')).toBe(true);
    expect(actions()).toEqual(['auth.two_factor.disable_failed (failed)']);
    ctx.code.locked = true;
    expect((await off({ code: '123456' })).status).toBe(429);
    expect(w().isEnrolled('aEditor')).toBe(true);
  });

  it('with a code from the app or a backup code: off, and every other session ends', async () => {
    for (const [code, kind] of [['123456', 'totp'], ['abcde-12345', 'backup']] as const) {
      w().reset();
      ctx.code.asked.length = 0;
      w().enrol('aEditor');
      const elsewhere = w().signIn('aEditor', { verified: true });
      as('aEditor');
      const res = await off({ code: ` ${code} ` });
      expect(await res.json()).toEqual({ enabled: false, otherSessionsEnded: 1 });
      expect(ctx.code.asked).toEqual([{ kind, code }]);
      expect(w().isEnrolled('aEditor')).toBe(false);
      expect(w().sessions.map((s) => s.id)).not.toContain(elsewhere.id);
      expect(w().sessions.find((s) => s.token === ctx.token)).toMatchObject({ twoFactorVerifiedAt: null });
      expect(w().audit.at(-1)).toMatchObject({ action: 'auth.two_factor.disabled', metadata: { otherSessionsEnded: 1 } });
      expect(JSON.stringify(w().audit)).not.toContain(code);
    }
  });

  it('is not there for someone who has not turned it on, or is not signed in', async () => {
    as('aEditor');
    expect((await off({ code: '123456' })).status).toBe(400);
    as(null);
    expect((await off({ code: '123456' })).status).toBe(401);
    expect(ctx.code.asked).toEqual([]);
  });
});

describe('one\'s own status', () => {
  it('says whether it is on, whether this session gave its code, the codes left, and why it is required', async () => {
    vi.stubEnv('REQUIRE_SUPER_ADMIN_TWO_FACTOR', '');
    w().require('tenant_a');
    as('aEditor', { verified: false });
    expect(await (await status()).json()).toEqual({ enabled: false, available: true, sessionVerified: false, backupCodesLeft: 0, hasPassword: true, required: { superAdmin: false, tenants: ['Acme'] } });
    w().enrol('aEditor');
    as('aEditor', { verified: true });
    expect(await (await status()).json()).toMatchObject({ enabled: true, sessionVerified: true, backupCodesLeft: 10 });
    as('superAdmin');
    expect((await (await status()).json()).required).toEqual({ superAdmin: true, tenants: [] });
    as('bOwner');
    expect((await (await status()).json()).required).toEqual({ superAdmin: false, tenants: [] });
    as('demoVisitor');
    expect(await (await status()).json()).toMatchObject({ available: false });
    as('nobody');
    expect(await (await status()).json()).toMatchObject({ hasPassword: false });
    as(null);
    expect((await status()).status).toBe(401);
  });
});
