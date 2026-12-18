import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { signActor, verifyActorSignature, namedActor, ACTOR_SIGNATURE_HEADER } from '../../../src/shared/audit/actor-signature.js';

const SECRET = 'a'.repeat(64);
const prod = { NODE_ENV: 'production', PROVISIONING_SECRET: SECRET };
const req = (headers: Record<string, string>) => ({ headers }) as never;

describe('actor signature', () => {
  it('a signature made with the shared secret verifies, for that actor only', () => {
    const now = 1_800_000_000_000;
    const sig = signActor('ana@example.com', SECRET, now);
    expect(verifyActorSignature('ana@example.com', sig, SECRET, now)).toBe(true);
    expect(verifyActorSignature('boss@example.com', sig, SECRET, now)).toBe(false);
    expect(verifyActorSignature('ana@example.com', sig, 'b'.repeat(64), now)).toBe(false);
  });

  it('expires after five minutes and is not valid from the future', () => {
    const now = 1_800_000_000_000;
    const sig = signActor('ana@example.com', SECRET, now);
    expect(verifyActorSignature('ana@example.com', sig, SECRET, now + 299_000)).toBe(true);
    expect(verifyActorSignature('ana@example.com', sig, SECRET, now + 301_000)).toBe(false);
    expect(verifyActorSignature('ana@example.com', sig, SECRET, now - 301_000)).toBe(false);
  });

  it('accepts the header exactly as the Admin UI builds it (admin/src/lib/actor-headers.ts)', () => {
    const now = 1_800_000_000_000;
    const t = Math.floor(now / 1000);
    const header = `t=${t},v1=${createHmac('sha256', SECRET).update(`actor:${t}:ada@example.com`).digest('hex')}`;
    expect(verifyActorSignature('ada@example.com', header, SECRET, now)).toBe(true);
  });

  it('refuses malformed signatures and an empty secret', () => {
    for (const bad of ['', 'nonsense', 't=abc,v1=00', 't=1800000000', 'v1=00', 't=1800000000,v1=zz', 't=1800000000,v1=']) {
      expect(verifyActorSignature('ana@example.com', bad, SECRET, 1_800_000_000_000)).toBe(false);
    }
    expect(verifyActorSignature('ana@example.com', signActor('ana@example.com', '', 1), '', 1)).toBe(false);
  });
});

describe('namedActor', () => {
  const signed = (actor: string) => ({ 'x-loomwork-actor': actor, [ACTOR_SIGNATURE_HEADER]: signActor(actor, SECRET) });

  it('in production a person is named only with a valid signature', () => {
    expect(namedActor(req(signed('ana@example.com')), prod)).toBe('ana@example.com');
    expect(namedActor(req({ 'x-loomwork-actor': 'boss@example.com' }), prod)).toBeUndefined();
    expect(namedActor(req({ ...signed('ana@example.com'), 'x-loomwork-actor': 'boss@example.com' }), prod)).toBeUndefined();
  });

  it('"mcp" is not a person and needs no signature', () => {
    expect(namedActor(req({ 'x-loomwork-actor': 'mcp' }), prod)).toBe('mcp');
  });

  it('outside production an unsigned name is accepted, but a wrong signature never is', () => {
    const dev = { NODE_ENV: 'development', PROVISIONING_SECRET: SECRET };
    expect(namedActor(req({ 'x-loomwork-actor': 'ana@example.com' }), dev)).toBe('ana@example.com');
    expect(namedActor(req({ 'x-loomwork-actor': 'ana@example.com', [ACTOR_SIGNATURE_HEADER]: 't=1,v1=00' }), dev)).toBeUndefined();
  });

  it('ignores values that are neither an email nor "mcp"', () => {
    for (const v of ['pipeline', 'system', 'a b@c.d', '', 'x@y\r\nz']) expect(namedActor(req({ 'x-loomwork-actor': v }), prod)).toBeUndefined();
  });
});
