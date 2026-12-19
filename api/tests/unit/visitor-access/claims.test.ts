import { describe, expect, it } from 'vitest';
import { createHmac, generateKeyPairSync, createSign } from 'node:crypto';
import { ACCESS_TAG, signVisitorClaims, verifyVisitorClaims } from '../../../src/modules/visitor-access/claims.js';

const SECRET = 'lwv_test-secret-of-enough-length-0123456789abcdef';
const OTHER = 'lwv_another-secret-of-enough-length-0123456789abcd';
const NOW = 1_800_000_000_000;
const at = (seconds = 0) => Math.floor(NOW / 1000) + seconds;
const claims = (over: Record<string, unknown> = {}) => ({ sub: 'visitor-1', access: ['members'], aud: 'env_a', iat: at(-10), exp: at(600), ...over });
const verify = (token: unknown, over: Partial<{ secrets: string[]; audience: string; now: number }> = {}) => verifyVisitorClaims(token, { secrets: [SECRET], audience: 'env_a', now: NOW, ...over });
const b64 = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

describe('a good token', () => {
  it('gives the visitor and their tags', () => {
    expect(verify(signVisitorClaims(claims({ access: ['members', 'gold', 'members'] }), SECRET))).toEqual({ ok: true, claims: { sub: 'visitor-1', tags: ['members', 'gold'], expiresAt: at(600) } });
  });

  it('may hold no tags, an audience list, no typ, and other claims that are ignored', () => {
    expect(verify(signVisitorClaims(claims({ access: [] }), SECRET))).toMatchObject({ ok: true, claims: { tags: [] } });
    expect(verify(signVisitorClaims(claims({ aud: ['other', 'env_a'] }), SECRET)).ok).toBe(true);
    expect(verify(signVisitorClaims(claims(), SECRET, { alg: 'HS256' })).ok).toBe(true);
    expect(verify(signVisitorClaims(claims({ role: 'admin', admin: true, scope: 'write', environment: 'env_b' }), SECRET))).toEqual({ ok: true, claims: { sub: 'visitor-1', tags: ['members'], expiresAt: at(600) } });
  });

  it('is accepted under either secret while one is being rotated out', () => {
    const old = signVisitorClaims(claims(), OTHER);
    expect(verify(old).ok).toBe(false);
    expect(verify(old, { secrets: [SECRET, OTHER] }).ok).toBe(true);
    expect(verify(signVisitorClaims(claims(), SECRET), { secrets: [SECRET, OTHER] }).ok).toBe(true);
  });
});

describe('forged tokens', () => {
  it.each([
    ['signed with another secret', () => signVisitorClaims(claims(), OTHER), 'signature'],
    ['with the payload changed after signing', () => { const [h, , s] = signVisitorClaims(claims(), SECRET).split('.'); return `${h}.${b64(claims({ access: ['members', 'staff'] }))}.${s}`; }, 'signature'],
    ['with the header changed after signing', () => { const [, p, s] = signVisitorClaims(claims(), SECRET).split('.'); return `${b64({ alg: 'HS256', typ: 'JWT', kid: 'x' })}.${p}.${s}`; }, 'signature'],
    ['with an empty signature', () => `${signVisitorClaims(claims(), SECRET).split('.').slice(0, 2).join('.')}.`, 'malformed'],
    ['with a truncated signature', () => signVisitorClaims(claims(), SECRET).slice(0, -6), 'signature'],
    ['signed with an empty secret', () => signVisitorClaims(claims(), ''), 'signature'],
  ])('%s', (_name, make, reason) => {
    expect(verify(make())).toEqual({ ok: false, reason });
  });

  it.each([
    ['alg none, no signature', { alg: 'none' }],
    ['alg None', { alg: 'None' }],
    ['alg HS384', { alg: 'HS384' }],
    ['alg HS512', { alg: 'HS512' }],
    ['alg as a list', { alg: ['HS256'] }],
    ['no alg', { typ: 'JWT' }],
    ['a typ that is not JWT', { alg: 'HS256', typ: 'at+jwt' }],
    ['a critical header', { alg: 'HS256', crit: ['exp'] }],
  ])('refuses %s, even when it is signed with the right secret', (_name, header) => {
    expect(verify(signVisitorClaims(claims(), SECRET, header))).toEqual({ ok: false, reason: 'algorithm' });
    const [h, p] = signVisitorClaims(claims(), SECRET, header).split('.');
    expect(verify(`${h}.${p}.`).ok).toBe(false);
  });

  it('refuses RS256, also when the "public key" is the secret (algorithm confusion)', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const input = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims())}`;
    const rs = createSign('RSA-SHA256').update(input).sign(privateKey).toString('base64url');
    expect(verify(`${input}.${rs}`)).toEqual({ ok: false, reason: 'algorithm' });
    const confused = createHmac('sha256', SECRET).update(input).digest('base64url');
    expect(verify(`${input}.${confused}`)).toEqual({ ok: false, reason: 'algorithm' });
  });

  it('takes one spelling of a signature: the spare bits of its last character must be zero', () => {
    const token = signVisitorClaims(claims(), SECRET);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = token.slice(-1);
    const others = [1, 2, 3].map((n) => alphabet[(alphabet.indexOf(last) & ~3) | ((alphabet.indexOf(last) + n) & 3)]!);
    expect(verify(token).ok).toBe(true);
    for (const other of others) expect(verify(token.slice(0, -1) + other), other).toEqual({ ok: false, reason: 'signature' });
    expect(verify(`${token}=`)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('has no secret to check against', () => {
    expect(verify(signVisitorClaims(claims(), SECRET), { secrets: [] })).toEqual({ ok: false, reason: 'signature' });
    expect(verify(signVisitorClaims(claims(), ''), { secrets: [''] })).toEqual({ ok: false, reason: 'signature' });
  });
});

describe('the wrong place or time', () => {
  it.each([
    ['another environment', { aud: 'env_b' }, 'audience'],
    ['no audience', { aud: undefined }, 'audience'],
    ['an audience list without this one', { aud: ['env_b', 'env_c'] }, 'audience'],
    ['an audience that is a number', { aud: 5 }, 'audience'],
    ['expired more than a minute ago', { iat: at(-800), exp: at(-61) }, 'expired'],
    ['issued more than a minute in the future', { iat: at(61), exp: at(600) }, 'not_yet_valid'],
    ['not valid before a later time', { nbf: at(120) }, 'not_yet_valid'],
    ['a lifetime over fifteen minutes', { iat: at(-10), exp: at(-10 + 901) }, 'lifetime'],
    ['a lifetime of a year', { iat: at(-10), exp: at(31_536_000) }, 'lifetime'],
    ['no expiry', { exp: undefined }, 'claims'],
    ['no issue time', { iat: undefined }, 'claims'],
    ['an expiry before the issue time', { iat: at(0), exp: at(-5) }, 'claims'],
    ['times as text', { iat: String(at(-10)), exp: String(at(600)) }, 'claims'],
    ['times as fractions', { iat: at(-10) + 0.5, exp: at(600) }, 'claims'],
    ['times in milliseconds', { iat: NOW - 10_000, exp: NOW + 600_000 }, 'claims'],
  ])('%s', (_name, over, reason) => {
    expect(verify(signVisitorClaims(claims(over), SECRET))).toEqual({ ok: false, reason });
  });

  it('allows a minute of clock difference each way, and exactly fifteen minutes', () => {
    expect(verify(signVisitorClaims(claims({ iat: at(-900), exp: at(-60) }), SECRET)).ok).toBe(true);
    expect(verify(signVisitorClaims(claims({ iat: at(60), exp: at(600) }), SECRET)).ok).toBe(true);
    expect(verify(signVisitorClaims(claims({ iat: at(0), exp: at(900) }), SECRET)).ok).toBe(true);
    expect(verify(signVisitorClaims(claims({ nbf: at(60) }), SECRET)).ok).toBe(true);
  });

  it('is for one environment only: the same token is refused where the audience differs', () => {
    const token = signVisitorClaims(claims(), SECRET);
    expect(verify(token, { audience: 'env_b' })).toEqual({ ok: false, reason: 'audience' });
    expect(verify(token, { audience: '' })).toEqual({ ok: false, reason: 'audience' });
  });
});

describe('claims that are not claims', () => {
  it.each([
    ['no sub', { sub: undefined }],
    ['an empty sub', { sub: '' }],
    ['a sub that is not text', { sub: 12 }],
    ['a sub of 201 characters', { sub: 'x'.repeat(201) }],
    ['no access list', { access: undefined }],
    ['access as text', { access: 'members' }],
    ['a tag with a capital', { access: ['Members'] }],
    ['a tag with a space', { access: ['gold members'] }],
    ['a tag that is a wildcard', { access: ['*'] }],
    ['an empty tag', { access: [''] }],
    ['a tag that is not text', { access: [{ $ne: null }] }],
    ['a tag of 51 characters', { access: ['a'.repeat(51)] }],
    ['51 tags', { access: Array.from({ length: 51 }, (_, i) => `t${i}`) }],
  ])('%s', (_name, over) => {
    expect(verify(signVisitorClaims(claims(over), SECRET))).toEqual({ ok: false, reason: 'claims' });
  });

  it('knows what a tag looks like', () => {
    for (const ok of ['members', 'gold-2026', 'tier_1', '9lives', 'a']) expect(ACCESS_TAG.test(ok)).toBe(true);
    for (const bad of ['', '-x', '_x', 'A', 'a b', 'a.b', 'a/b', 'é', 'a'.repeat(51)]) expect(ACCESS_TAG.test(bad)).toBe(false);
  });
});

describe('things that are not tokens', () => {
  it.each([
    ['nothing', undefined],
    ['an empty string', ''],
    ['a number', 5],
    ['a list', ['a.b.c']],
    ['two parts', 'a.b'],
    ['four parts', 'a.b.c.d'],
    ['parts that are not base64url', 'a+b.c/d.e=='],
    ['a header that is not JSON', `${b64('not json')}.${b64(claims())}.${'A'.repeat(43)}`],
    ['a header that is a list', `${b64(['HS256'])}.${b64(claims())}.${'A'.repeat(43)}`],
    ['one longer than 4,096 characters', `${b64({ alg: 'HS256' })}.${'A'.repeat(4096)}.${'A'.repeat(43)}`],
  ])('%s', (_name, token) => {
    expect(verify(token)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('a payload that is not an object is refused after its signature checks out', () => {
    const input = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(['sub'])}`;
    expect(verify(`${input}.${createHmac('sha256', SECRET).update(input).digest('base64url')}`)).toEqual({ ok: false, reason: 'malformed' });
  });
});

describe('the client package signs what this verifies', () => {
  it('a token from @loomwork-cms/client is accepted, for its audience and its lifetime', async () => {
    const { signVisitorClaims: sign } = await import('../../../../packages/client/src/visitor.js');
    const token = await sign({ secret: SECRET, audience: 'env_a', subject: 'user-7', tags: ['members', 'gold'], now: NOW });
    expect(verify(token)).toEqual({ ok: true, claims: { sub: 'user-7', tags: ['members', 'gold'], expiresAt: at(900) } });
    expect(verify(token, { audience: 'env_b' })).toEqual({ ok: false, reason: 'audience' });
    expect(verify(token, { secrets: [OTHER] })).toEqual({ ok: false, reason: 'signature' });
    expect(verify(token, { now: NOW + 961_000 })).toEqual({ ok: false, reason: 'expired' });
  });
});
