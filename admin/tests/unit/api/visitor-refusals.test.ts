import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// Every Prisma call fails the test: a visitor must be refused before any data is read
const prisma = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (_t, model) =>
        new Proxy({}, { get: (_m, method) => () => { throw new Error(`prisma.${String(model)}.${String(method)} called`); } }),
    })
);
vi.mock('../../../src/lib/db', () => ({ prisma }));
vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: vi.fn(async (id: string) => id === 'visitor'),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
const session = { user: { id: 'visitor', email: 'demo@example.com', isSuperAdmin: false }, session: { id: 's-1' } };
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: vi.fn(async () => session) } } }));
vi.mock('../../../src/lib/auth-server', () => ({ getServerSession: vi.fn(async () => session) }));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(), logAuditEvent: vi.fn() }));
vi.mock('../../../src/lib/api-key', () => ({ createApiKey: vi.fn(), listApiKeys: vi.fn(), revokeApiKey: vi.fn() }));
vi.mock('../../../src/lib/team', () => ({
  inviteMember: vi.fn(), listInvites: vi.fn(), cancelInvite: vi.fn(), resendInvite: vi.fn(), updateMember: vi.fn(), removeMember: vi.fn(),
}));

import * as apiKeys from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/api-keys/route';
import * as apiKey from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/api-keys/[keyId]/route';
import * as keys from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/route';
import * as key from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/route';
import * as rotate from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/rotate/route';
import * as extend from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/extend/route';
import * as secondary from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/keys/[keyId]/secondary/route';
import * as environment from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/route';
import * as environments from '../../../src/app/api/tenants/[tenantId]/environments/route';
import * as defaultEnv from '../../../src/app/api/tenants/[tenantId]/environments/[environmentId]/default/route';
import * as invites from '../../../src/app/api/tenants/[tenantId]/invites/route';
import * as invite from '../../../src/app/api/tenants/[tenantId]/invites/[inviteId]/route';
import * as resend from '../../../src/app/api/tenants/[tenantId]/invites/[inviteId]/resend/route';
import * as member from '../../../src/app/api/tenants/[tenantId]/members/[memberId]/route';
import { visitorAreaMessage } from '../../../src/lib/demo-visitor-guard';

type Params = { tenantId: string; environmentId: string; keyId: string; inviteId: string; memberId: string };
type Handler = (req: NextRequest, ctx: { params: Promise<Params> }) => Promise<Response>;
const ctx = (): { params: Promise<Params> } => ({ params: Promise.resolve({ tenantId: 't-1', environmentId: 'e-1', keyId: 'k-1', inviteId: 'i-1', memberId: 'm-1' }) });
const req = (method: string) =>
  new NextRequest('http://localhost:3801/api/x', { method, ...(method !== 'GET' && { body: '{"name":"x"}', headers: { 'content-type': 'application/json' } }) });

const cases: Array<[string, string, Handler, Parameters<typeof visitorAreaMessage>[0]]> = [
  ['api-keys', 'GET', apiKeys.GET as Handler, 'api-keys'],
  ['api-keys', 'POST', apiKeys.POST as Handler, 'api-keys'],
  ['api-keys/[keyId]', 'DELETE', apiKey.DELETE as Handler, 'api-keys'],
  ['keys', 'GET', keys.GET as Handler, 'api-keys'],
  ['keys', 'POST', keys.POST as Handler, 'api-keys'],
  ['keys/[keyId]', 'GET', key.GET as Handler, 'api-keys'],
  ['keys/[keyId]', 'DELETE', key.DELETE as Handler, 'api-keys'],
  ['keys/[keyId]/rotate', 'POST', rotate.POST as Handler, 'api-keys'],
  ['keys/[keyId]/extend', 'POST', extend.POST as Handler, 'api-keys'],
  ['keys/[keyId]/secondary', 'POST', secondary.POST as Handler, 'api-keys'],
  ['environments/[environmentId]', 'GET', environment.GET as Handler, 'environments'],
  ['environments/[environmentId]', 'PATCH', environment.PATCH as Handler, 'environments'],
  ['environments/[environmentId]', 'DELETE', environment.DELETE as Handler, 'environments'],
  ['environments', 'POST', environments.POST as Handler, 'environments'],
  ['environments/[environmentId]/default', 'POST', defaultEnv.POST as Handler, 'environments'],
  ['invites', 'GET', invites.GET as Handler, 'team'],
  ['invites', 'POST', invites.POST as Handler, 'team'],
  ['invites/[inviteId]', 'DELETE', invite.DELETE as Handler, 'team'],
  ['invites/[inviteId]/resend', 'POST', resend.POST as Handler, 'team'],
  ['members/[memberId]', 'PATCH', member.PATCH as Handler, 'team'],
  ['members/[memberId]', 'DELETE', member.DELETE as Handler, 'team'],
];

describe('settings data routes refuse the demo visitor (spec 058)', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));

  it.each(cases)('%s %s answers 403', async (_name, method, handler, area) => {
    const res = await handler(req(method), ctx());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: visitorAreaMessage(area) });
  });
});
