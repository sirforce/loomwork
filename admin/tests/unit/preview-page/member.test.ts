/** A team preview link opened by a signed-in member: the one place the preview page reads a session (spec 083, step 3) */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string }; session: { token: string } },
  demo: false,
  environment: { id: 'env_1', tenantId: 'tenant_1' } as null | { id: string; tenantId: string },
  permission: { allowed: true, role: 'VIEWER', superAdmin: false } as { allowed: boolean; role: string | null; superAdmin?: boolean },
  twoFactor: null as null | object,
  key: 'cms_write_0123456789abcdef0123456789abcdef' as string | null,
  order: [] as string[],
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: async (input: { query?: { disableCookieCache?: boolean } }) => (state.order.push(input.query?.disableCookieCache ? 'session' : 'session-from-cache'), state.session) } } }));
vi.mock('@/lib/db', () => ({ prisma: { environment: { findUnique: async () => (state.order.push('environment'), state.environment) } } }));
vi.mock('@/lib/permissions', () => ({ checkPermission: async (...args: unknown[]) => (state.order.push(`permission:${args.join(',')}`), state.permission) }));
vi.mock('@/lib/environment-keys', () => ({ getProxyKey: async (id: string, type: string) => (state.order.push(`key:${id}:${type}`), state.key) }));
vi.mock('@/lib/demo-visitor', () => ({ isDemoVisitor: async () => state.demo }));
vi.mock('@/lib/two-factor/gate', () => ({ tenantEntryRefusal: async (_token: string, tenant: string) => (state.order.push(`two-factor:${tenant}`), state.twoFactor), sessionToken: (session: { session?: { token?: string } } | null) => session?.session?.token || null }));

import { memberFeedback, openForMember } from '../../../src/lib/preview-page/member';

const TOKEN = 'T'.repeat(43);
const calls: Array<{ url: string; init: RequestInit }> = [];
let locate: () => Response;
let open: () => Response;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const content = { fields: { headline: 'Hi' }, preview: {}, title: 'Hi' };

beforeEach(() => {
  Object.assign(state, { session: { user: { id: 'usr_1', email: 'member@a.test' }, session: { token: 't' } }, demo: false, environment: { id: 'env_1', tenantId: 'tenant_1' }, permission: { allowed: true, role: 'VIEWER', superAdmin: false }, twoFactor: null, key: 'cms_write_0123456789abcdef0123456789abcdef' });
  state.order.length = 0;
  calls.length = 0;
  locate = () => json(200, { data: { environment_id: 'env_1' } });
  open = () => json(200, { data: content });
  vi.stubEnv('CMS_API_URL', 'http://api:3800');
  vi.stubEnv('PROVISIONING_SECRET', 'shared-secret-0123456789abcdefghij');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    state.order.push(String(url).replace('http://api:3800', ''));
    return String(url).includes('/internal/') ? locate() : open();
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const headers = new Headers({ cookie: 'better-auth.session_token=x' });

describe('openForMember', () => {
  it('opens the link for a member of its environment, as that person, in this order', async () => {
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: true, content });
    expect(state.order).toEqual(['session', '/v2/internal/preview-links/locate/', 'environment', 'permission:usr_1,tenant_1,env_1,VIEWER', 'two-factor:tenant_1', 'key:env_1:WRITE', '/v2/preview/open/']);
    // The token travels in bodies, never in an address
    for (const call of calls) expect(call.url).not.toContain(TOKEN);
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ token: TOKEN });
    const sent = new Headers(calls[1]!.init.headers);
    expect(sent.get('authorization')).toBe('Bearer cms_write_0123456789abcdef0123456789abcdef');
    expect(sent.get('x-loomwork-actor')).toBe('member@a.test');
    expect(sent.get('x-loomwork-actor-id')).toBe('usr_1');
    expect(sent.get('x-loomwork-actor-role')).toBe('VIEWER');
    expect(sent.get('x-loomwork-actor-signature')).toMatch(/v2=[0-9a-f]{64}/);
    // The look-up is the Admin UI's own, with the shared secret and no person
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer shared-secret-0123456789abcdefghij');
  });

  it('asks nothing of the API for someone who is not signed in', async () => {
    state.session = null;
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'signed-out' });
    expect(calls).toEqual([]);
  });

  it('treats a session without a token as no session: nothing could check its two-step standing', async () => {
    state.session = { user: { id: 'usr_1', email: 'member@a.test' }, session: { token: '' } };
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'signed-out' });
    expect(calls).toEqual([]);
  });

  it('shows nothing to a signed-in person who is not a member: no key is fetched, the link is not opened', async () => {
    state.permission = { allowed: false, role: null };
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'not-a-member' });
    expect(state.order).not.toContain('key:env_1:WRITE');
    expect(calls.map((c) => c.url)).toEqual(['http://api:3800/v2/internal/preview-links/locate/']);
  });

  it('says the same to them when the link is not a live team link at all', async () => {
    locate = () => json(404, { message: 'Preview link not found' });
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'not-a-member' });
    state.environment = null;
    locate = () => json(200, { data: { environment_id: 'env_gone' } });
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'not-a-member' });
  });

  it('never opens for the demo visitor', async () => {
    state.demo = true;
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'not-a-member' });
    expect(calls).toEqual([]);
  });

  it('does not enter a tenant that asks for two-step sign-in before that is done', async () => {
    state.twoFactor = { action: 'verify' };
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'finish-sign-in' });
    expect(state.order).not.toContain('/v2/preview/open/');
  });

  it('signs a super admin as one, and the role a member holds there', async () => {
    state.permission = { allowed: true, role: 'OWNER', superAdmin: true };
    await openForMember(TOKEN, headers);
    const sent = new Headers(calls[1]!.init.headers);
    expect([sent.get('x-loomwork-actor-role'), sent.get('x-loomwork-actor-super')]).toEqual(['OWNER', '1']);
  });

  it.each([[404, 'gone'], [410, 'expired'], [403, 'not-a-member'], [500, 'unavailable']] as const)('passes on the API\'s refusal: %i', async (status, why) => {
    open = () => json(status, {});
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why });
  });

  it('is unavailable, not open, when the API cannot be reached or nothing is set up', async () => {
    locate = () => {
      throw new Error('down');
    };
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'unavailable' });
    vi.stubEnv('PROVISIONING_SECRET', '');
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'unavailable' });
    vi.stubEnv('PROVISIONING_SECRET', 'shared-secret-0123456789abcdefghij');
    locate = () => json(200, { data: { environment_id: 'env_1' } });
    state.key = null;
    expect(await openForMember(TOKEN, headers)).toEqual({ ok: false, why: 'unavailable' });
  });
});

describe('memberFeedback', () => {
  it('sends the verdict as the member, after the same checks', async () => {
    open = () => json(201, { data: { status: 'recorded' } });
    expect(await memberFeedback(TOKEN, headers, { feedback: 'approved', comment: 'Fine' })).toEqual({ ok: true });
    expect(calls[1]!.url).toBe('http://api:3800/v2/preview/open/feedback/');
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ token: TOKEN, feedback: 'approved', comment: 'Fine' });
    state.session = null;
    expect(await memberFeedback(TOKEN, headers, { feedback: 'approved' })).toEqual({ ok: false, why: 'signed-out' });
  });
});
