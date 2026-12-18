import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { actorHeaders } from '@/lib/actor-headers';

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
