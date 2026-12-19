/**
 * Spec 051: one Actor for workflow, bulk, preview, forms, notes and hooks. A person is named only by the Admin UI,
 * with a signature that covers their id and their role in that environment.
 */
import { describe, it, expect } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { signActorIdentity, namedIdentity, verifyActorSignature, signActor } from '../../../src/shared/audit/actor-signature.js';
import { requestActor, storedActor, actorHasRole, type Actor } from '../../../src/shared/actor/index.js';

const SECRET = 'a-provisioning-secret-for-tests-0123456789';
const prod = { NODE_ENV: 'production', PROVISIONING_SECRET: SECRET };
const person = { email: 'ana@example.com', id: 'usr_ana', role: 'EDITOR' as const };
const req = (over: Record<string, unknown>, headers: Record<string, string> = {}) =>
  ({ headers, tokenType: 'WRITE', apiTokenId: 'tok_1', apiTokenPrefix: 'cms_write_ab', organization: { id: 'org_1', externalId: 'env_dev' }, ...over }) as unknown as FastifyRequest;
const signed = (p = person, extra: { superAdmin?: boolean; environment?: string } = {}) => ({
  'x-loomwork-actor': p.email,
  'x-loomwork-actor-id': p.id,
  'x-loomwork-actor-role': p.role,
  ...(extra.superAdmin && { 'x-loomwork-actor-super': '1' }),
  'x-loomwork-actor-signature': signActorIdentity({ ...p, superAdmin: extra.superAdmin === true, environment: extra.environment ?? 'env_dev' }, SECRET),
});

describe('signed identity', () => {
  it('names a person with their id and role', () => {
    expect(namedIdentity(req({}, signed()), prod)).toEqual({ email: 'ana@example.com', id: 'usr_ana', role: 'EDITOR', superAdmin: false });
  });

  it('the same header still verifies for an older reader that only knows the email', () => {
    expect(verifyActorSignature('ana@example.com', signed()['x-loomwork-actor-signature'], SECRET)).toBe(true);
  });

  it('refuses a changed id, a raised role, a claimed super admin, another email, an old or foreign signature', () => {
    const h = signed();
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-id': 'usr_boss' }), prod)).toBeUndefined();
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-role': 'OWNER' }), prod)).toBeUndefined();
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-super': '1' }), prod)).toBeUndefined();
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor': 'boss@example.com' }), prod)).toBeUndefined();
    const old = signActorIdentity({ ...person, superAdmin: false, environment: 'env_dev' }, SECRET, Date.now() - 6 * 60_000);
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-signature': old }), prod)).toBeUndefined();
    const foreign = signActorIdentity({ ...person, superAdmin: false, environment: 'env_dev' }, 'another secret entirely');
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-signature': foreign }), prod)).toBeUndefined();
  });

  it('a signature made for one environment says nothing in another', () => {
    expect(namedIdentity(req({}, signed(person, { environment: 'env_prod' })), prod)).toBeUndefined();
    expect(namedIdentity(req({ organization: { id: 'org_2', externalId: 'env_prod' } }, signed()), prod)).toBeUndefined();
    expect(namedIdentity(req({ organization: { id: 'org_3', externalId: null } }, signed()), prod)).toBeUndefined();
  });

  it('believes a signed person whatever characters their address has, and still refuses a header that is not an address', () => {
    for (const email of ["o'brien@example.com", 'r&d@example.com', 'first.last+tag@sub.example.co.uk', 'what?@example.com']) {
      expect(namedIdentity(req({}, signed({ ...person, email })), prod), email).toMatchObject({ email, id: 'usr_ana' });
    }
    for (const email of ['no-at-sign', 'two@@example.com', 'has space@example.com', 'line\nbreak@example.com', `${'x'.repeat(250)}@example.com`]) {
      expect(namedIdentity(req({}, signed({ ...person, email })), prod), JSON.stringify(email)).toBeUndefined();
    }
  });

  it('an email-only signature (an older Admin UI) gives no id and no role', () => {
    const h = { 'x-loomwork-actor': 'ana@example.com', 'x-loomwork-actor-id': 'usr_ana', 'x-loomwork-actor-role': 'OWNER', 'x-loomwork-actor-signature': signActor('ana@example.com', SECRET) };
    expect(namedIdentity(req({}, h), prod)).toBeUndefined();
  });

  it('in production nothing unsigned is believed; elsewhere it is, so local tools work', () => {
    const h = { 'x-loomwork-actor': 'ana@example.com', 'x-loomwork-actor-id': 'usr_ana', 'x-loomwork-actor-role': 'ADMIN' };
    expect(namedIdentity(req({}, h), prod)).toBeUndefined();
    expect(namedIdentity(req({}, h), { NODE_ENV: 'development' })).toMatchObject({ id: 'usr_ana', role: 'ADMIN' });
    expect(namedIdentity(req({}, { ...h, 'x-loomwork-actor-role': 'ROOT' }), { NODE_ENV: 'development' })).toBeUndefined();
  });
});

describe('requestActor', () => {
  it('a write key with a signed person is that person', () => {
    expect(requestActor(req({}, signed()), prod)).toEqual({ type: 'admin_user', id: 'usr_ana', email: 'ana@example.com', role: 'EDITOR' });
    expect(requestActor(req({}, signed({ ...person, role: 'OWNER' }, { superAdmin: true })), prod)).toMatchObject({ role: 'OWNER', super_admin: true });
  });

  it('a write key alone is the key', () => {
    expect(requestActor(req({}), prod)).toEqual({ type: 'api_key', id: 'tok_1', label: 'cms_write_ab' });
  });

  it('a read key can never name a person', () => {
    expect(requestActor(req({ tokenType: 'READ', apiTokenId: 'tok_r', apiTokenPrefix: 'cms_read_ab' }, signed()), prod)).toEqual({ type: 'api_key', id: 'tok_r', label: 'cms_read_ab' });
  });

  it('a person who is named but cannot be verified is refused, never treated as the key (which has Admin rights)', () => {
    const forged = { ...signed(), 'x-loomwork-actor-role': 'OWNER' };
    expect(() => requestActor(req({}, forged), prod)).toThrow(/could not be verified/);
    // An Admin UI from before signed roles: email only
    const old = { 'x-loomwork-actor': 'ana@example.com', 'x-loomwork-actor-signature': signActor('ana@example.com', SECRET) };
    expect(() => requestActor(req({}, old), prod)).toThrow(/could not be verified/);
    // Unsigned, in production
    expect(() => requestActor(req({}, { 'x-loomwork-actor': 'ana@example.com' }), prod)).toThrow(/could not be verified/);
    expect(() => requestActor(req({}, { 'x-loomwork-actor-role': 'OWNER' }), prod)).toThrow(/could not be verified/);
    // Signed for another environment
    expect(() => requestActor(req({ organization: { id: 'org_2', externalId: 'env_prod' } }, signed()), prod)).toThrow(/could not be verified/);
    try {
      requestActor(req({}, forged), prod);
    } catch (error) {
      expect(error).toMatchObject({ status: 403 });
    }
  });

  it('the MCP server is not a person: it acts as its key', () => {
    expect(requestActor(req({}, { 'x-loomwork-actor': 'mcp' }), prod)).toEqual({ type: 'api_key', id: 'tok_1', label: 'cms_write_ab' });
  });

  it('the provisioning secret is the system, or the person it names', () => {
    expect(requestActor(req({ provisioning: true, tokenType: undefined, apiTokenId: undefined }), prod)).toEqual({ type: 'system', id: 'provisioning' });
    expect(requestActor(req({ provisioning: true, tokenType: undefined, apiTokenId: undefined }, signed()), prod)).toMatchObject({ type: 'admin_user', id: 'usr_ana' });
  });

  it('no credentials at all is no actor', () => {
    expect(requestActor(req({ tokenType: undefined, apiTokenId: undefined }), prod)).toBeNull();
  });
});

describe('what is stored and what a role allows', () => {
  it('stores who, never the role they held', () => {
    const a: Actor = { type: 'admin_user', id: 'usr_ana', email: 'ana@example.com', role: 'ADMIN', super_admin: true };
    expect(storedActor(a)).toEqual({ type: 'admin_user', id: 'usr_ana', email: 'ana@example.com' });
    expect(storedActor({ type: 'api_key', id: 'tok_1', label: 'cms_write_ab' })).toEqual({ type: 'api_key', id: 'tok_1', label: 'cms_write_ab' });
  });

  it('keys and the system hold Admin rights in their environment; people hold their role; visitors none', () => {
    expect(actorHasRole({ type: 'api_key', id: 't' }, 'ADMIN')).toBe(true);
    expect(actorHasRole({ type: 'api_key', id: 't' }, 'OWNER')).toBe(false);
    expect(actorHasRole({ type: 'system', id: 's' }, 'ADMIN')).toBe(true);
    expect(actorHasRole({ type: 'admin_user', id: 'u', email: 'e@x.test', role: 'EDITOR' }, 'EDITOR')).toBe(true);
    expect(actorHasRole({ type: 'admin_user', id: 'u', email: 'e@x.test', role: 'EDITOR' }, 'ADMIN')).toBe(false);
    expect(actorHasRole({ type: 'admin_user', id: 'u', email: 'e@x.test', role: 'VIEWER' }, 'EDITOR')).toBe(false);
    expect(actorHasRole({ type: 'visitor', id: 'v' }, 'VIEWER')).toBe(false);
  });
});
