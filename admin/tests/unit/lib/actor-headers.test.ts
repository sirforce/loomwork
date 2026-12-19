import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { actorHeaders, identityHeaders } from '@/lib/actor-headers';

const SECRET = 'd'.repeat(64);

describe('actorHeaders', () => {
  it('names the user and signs the name with the provisioning secret', () => {
    const now = 1_800_000_000_000;
    const h = actorHeaders('ada@example.com', { PROVISIONING_SECRET: SECRET }, now);
    expect(h['X-Loomwork-Actor']).toBe('ada@example.com');
    const t = Math.floor(now / 1000);
    const mac = createHmac('sha256', SECRET).update(`actor:${t}:ada@example.com`).digest('hex');
    expect(h['X-Loomwork-Actor-Signature']).toBe(`t=${t},v1=${mac}`);
  });

  it('sends the bare name when there is no secret (local development)', () => {
    expect(actorHeaders('ada@example.com', {})).toEqual({ 'X-Loomwork-Actor': 'ada@example.com' });
  });

  it('sends nothing without a user', () => {
    expect(actorHeaders(undefined, { PROVISIONING_SECRET: SECRET })).toEqual({});
    expect(actorHeaders('', { PROVISIONING_SECRET: SECRET })).toEqual({});
    expect(actorHeaders(null, { PROVISIONING_SECRET: SECRET })).toEqual({});
  });
});

describe('identityHeaders (spec 051)', () => {
  const now = 1_800_000_000_000;
  const t = Math.floor(now / 1000);
  const ada = { email: 'ada@example.com', id: 'usr_ada', role: 'EDITOR' as const, environmentId: 'env_dev' };
  const mac = (text: string) => createHmac('sha256', SECRET).update(text).digest('hex');

  it('adds the id and the role, and signs them with the email and the environment', () => {
    const h = identityHeaders(ada, { PROVISIONING_SECRET: SECRET }, now);
    expect(h).toEqual({
      'X-Loomwork-Actor': 'ada@example.com',
      'X-Loomwork-Actor-Id': 'usr_ada',
      'X-Loomwork-Actor-Role': 'EDITOR',
      'X-Loomwork-Actor-Signature': `t=${t},v1=${mac(`actor:${t}:ada@example.com`)},v2=${mac(`actor2:${t}:ada@example.com:usr_ada:EDITOR:0:env_dev`)}`,
    });
    // The email-only part is what actorHeaders sends, so older readers keep working
    expect(h['X-Loomwork-Actor-Signature']!.startsWith(actorHeaders('ada@example.com', { PROVISIONING_SECRET: SECRET }, now)['X-Loomwork-Actor-Signature']!)).toBe(true);
  });

  it('marks a super admin, inside the signature', () => {
    const h = identityHeaders({ ...ada, role: 'OWNER', superAdmin: true }, { PROVISIONING_SECRET: SECRET }, now);
    expect(h['X-Loomwork-Actor-Super']).toBe('1');
    expect(h['X-Loomwork-Actor-Signature']).toContain(`v2=${mac(`actor2:${t}:ada@example.com:usr_ada:OWNER:1:env_dev`)}`);
    expect(identityHeaders(ada, { PROVISIONING_SECRET: SECRET }, now)['X-Loomwork-Actor-Super']).toBeUndefined();
  });

  it('a different role, person or environment is a different signature', () => {
    const sig = (over: object) => identityHeaders({ ...ada, ...over }, { PROVISIONING_SECRET: SECRET }, now)['X-Loomwork-Actor-Signature'];
    expect(new Set([sig({}), sig({ role: 'ADMIN' }), sig({ id: 'usr_bob' }), sig({ environmentId: 'env_prod' }), sig({ superAdmin: true })]).size).toBe(5);
  });

  it('sends the bare values without a secret, and no identity without a person or an environment', () => {
    expect(identityHeaders(ada, {})).toEqual({ 'X-Loomwork-Actor': 'ada@example.com', 'X-Loomwork-Actor-Id': 'usr_ada', 'X-Loomwork-Actor-Role': 'EDITOR' });
    expect(identityHeaders({ ...ada, email: null }, { PROVISIONING_SECRET: SECRET })).toEqual({});
    expect(identityHeaders({ ...ada, environmentId: '' }, { PROVISIONING_SECRET: SECRET }, now)).toEqual(actorHeaders('ada@example.com', { PROVISIONING_SECRET: SECRET }, now));
  });
});
