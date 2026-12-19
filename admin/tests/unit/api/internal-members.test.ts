/**
 * Spec 071: the CMS API asks who the members of an environment are (to check mentions and fill a picker), with
 * a signed question. Only members with a role there are named.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';

const SECRET = 'members-provisioning-secret-0123456789abcdef';

vi.mock('../../../src/lib/db', async () => {
  const { accessPrisma } = await import('../../fixtures/access');
  return { prisma: accessPrisma() };
});

import { POST } from '../../../src/app/api/internal/members/route';
import { mentionableMembers, signMembersAnswer, verifyMembersQuestion } from '../../../src/lib/reviewers';
import { ENV_NAMES, ENVIRONMENTS, PEOPLE, PERSON_NAMES, effectiveRole } from '../../fixtures/access';

const sign = (environmentId: string, body: string, secret = SECRET, at = Date.now(), prefix = 'members') => {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${prefix}:${t}:${environmentId}:${body}`).digest('hex')}`;
};
const ask = (body: object, signature?: string | null) => {
  const raw = JSON.stringify(body);
  const environmentId = (body as { environment_id?: string }).environment_id ?? '';
  return POST(new NextRequest('http://admin.internal:3801/api/internal/members', { method: 'POST', headers: { 'content-type': 'application/json', ...(signature !== null && { 'x-loomwork-signature': signature ?? sign(environmentId, raw) }) }, body: raw }));
};

beforeEach(() => vi.stubEnv('PROVISIONING_SECRET', SECRET));
afterEach(() => vi.unstubAllEnvs());

describe('who can be mentioned in an environment', () => {
  it.each(ENV_NAMES)('%s: exactly the members with a role there, super admins who are not members left out', async (env) => {
    const { id, tenantId } = ENVIRONMENTS[env];
    const members = await mentionableMembers(tenantId, id);
    const expected = PERSON_NAMES.filter((name) => !PEOPLE[name].isSuperAdmin && effectiveRole(name, env) !== null)
      .map((name) => ({ email: PEOPLE[name].email, role: effectiveRole(name, env) }))
      .sort((a, b) => a.email.localeCompare(b.email));
    expect(members.map((m) => ({ email: m.email, role: m.role }))).toEqual(expected);
    expect(members.map((m) => m.email)).not.toContain(PEOPLE.superAdmin.email);
    expect(members.map((m) => m.email)).not.toContain(PEOPLE.nobody.email);
  });

  it('gives the role held in that environment, not the tenant-wide one', async () => {
    const dev = await mentionableMembers('tenant_a', 'env_a_dev');
    const prod = await mentionableMembers('tenant_a', 'env_a_prod');
    expect(dev.find((m) => m.email === PEOPLE.aEditor.email)!.role).toBe('EDITOR');
    expect(prod.find((m) => m.email === PEOPLE.aEditor.email)!.role).toBe('VIEWER');
  });
});

describe('POST /api/internal/members', () => {
  it('answers a signed question, and signs the answer over it', async () => {
    const body = { environment_id: 'env_a_dev' };
    const signature = sign('env_a_dev', JSON.stringify(body));
    const res = await ask(body, signature);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(res.headers.get('x-loomwork-signature')).toBe(signMembersAnswer(signature, text));
    expect(res.headers.get('cache-control')).toBe('no-store');
    const emails = (JSON.parse(text) as { members: Array<{ email: string }> }).members.map((m) => m.email);
    expect(emails).toContain(PEOPLE.aViewer.email);
    expect(emails).not.toContain(PEOPLE.bOwner.email);
  });

  it.each([
    ['no signature', (b: object) => ask(b, null)],
    ['a signature by another secret', (b: object) => ask(b, sign('env_a_dev', JSON.stringify(b), 'another-secret'))],
    ['a signature for another environment', (b: object) => ask(b, sign('env_b_dev', JSON.stringify(b)))],
    ['a signature over another body', (b: object) => ask(b, sign('env_a_dev', '{}'))],
    ['a signature six minutes old', (b: object) => ask(b, sign('env_a_dev', JSON.stringify(b), SECRET, Date.now() - 6 * 60_000))],
    ['a reviewers question', (b: object) => ask(b, sign('env_a_dev', JSON.stringify(b), SECRET, Date.now(), 'reviewers'))],
    ['a malformed signature', (b: object) => ask(b, 'v1=abc')],
  ])('answers 404 with nothing for %s', async (_name, send) => {
    const res = await send({ environment_id: 'env_a_dev' });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('@');
  });

  it('answers 404 for an unknown environment, a bad id, bad JSON and an oversized body, signed or not', async () => {
    expect((await ask({ environment_id: 'env_nowhere' })).status).toBe(404);
    expect((await ask({ environment_id: '../env_a_dev' })).status).toBe(404);
    expect((await ask({})).status).toBe(404);
    const raw = '{not json';
    expect((await POST(new NextRequest('http://admin.internal:3801/api/internal/members', { method: 'POST', headers: { 'x-loomwork-signature': sign('env_a_dev', raw) }, body: raw }))).status).toBe(404);
    const big = JSON.stringify({ environment_id: 'env_a_dev', pad: 'x'.repeat(5000) });
    expect((await POST(new NextRequest('http://admin.internal:3801/api/internal/members', { method: 'POST', headers: { 'x-loomwork-signature': sign('env_a_dev', big) }, body: big }))).status).toBe(404);
  });

  it('believes nothing without a shared secret', async () => {
    vi.stubEnv('PROVISIONING_SECRET', '');
    const body = JSON.stringify({ environment_id: 'env_a_dev' });
    expect(verifyMembersQuestion(sign('env_a_dev', body, ''), 'env_a_dev', body)).toBe(false);
    expect((await ask({ environment_id: 'env_a_dev' }, sign('env_a_dev', body, ''))).status).toBe(404);
  });
});
