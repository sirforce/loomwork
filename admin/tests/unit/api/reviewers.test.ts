/**
 * Spec 068: who can decide a form review in an environment. The CMS API asks with a signed question (it does not
 * know who is a member); the pipeline designer asks for a warning before a step is saved.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import type { PersonName } from '../../fixtures/access';

const SECRET = 'reviewers-provisioning-secret-0123456789abcdef';
const who = vi.hoisted(() => ({ person: 'aEditor' as string | null }));

vi.mock('../../../src/lib/db', async () => {
  const { accessPrisma } = await import('../../fixtures/access');
  return { prisma: accessPrisma() };
});
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', async () => {
  const { PEOPLE } = await import('../../fixtures/access');
  return { auth: { api: { getSession: vi.fn(async () => (who.person ? { user: { id: PEOPLE[who.person as PersonName].id, email: PEOPLE[who.person as PersonName].email }, session: { id: 's-1' } } : null)) } } };
});

import { POST as internal } from '../../../src/app/api/internal/reviewers/route';
import { POST as ask } from '../../../src/app/api/reviewers/route';
import { cleanEmails, reviewersAnswer, signReviewersAnswer, verifyReviewersQuestion } from '../../../src/lib/reviewers';
import { ENV_NAMES, ENVIRONMENTS, PEOPLE, PERSON_NAMES, effectiveRole, holds } from '../../fixtures/access';

const sign = (environmentId: string, body: string, secret = SECRET, at = Date.now()) => {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`reviewers:${t}:${environmentId}:${body}`).digest('hex')}`;
};
const question = (body: object, signature?: string | null) => {
  const raw = JSON.stringify(body);
  const environmentId = (body as { environment_id?: string }).environment_id ?? '';
  return internal(new NextRequest('http://admin.internal:3801/api/internal/reviewers', { method: 'POST', headers: { 'content-type': 'application/json', ...(signature !== null && { 'x-loomwork-signature': signature ?? sign(environmentId, raw) }) }, body: raw }));
};
const EVERYONE = Object.values(PEOPLE).map((p) => p.email);

beforeEach(() => vi.stubEnv('PROVISIONING_SECRET', SECRET));
afterEach(() => vi.unstubAllEnvs());

describe('who can decide in an environment', () => {
  it('is the members with Editor or above there, with a role set for the environment replacing the tenant-wide one', async () => {
    expect(await reviewersAnswer('tenant_a', 'env_a_dev', EVERYONE.map((e) => e.toUpperCase()))).toEqual({
      can: ['OWNER@A.TEST', 'ADMIN@A.TEST', 'EDITOR@A.TEST'],
      admins: ['owner@a.test', 'admin@a.test'],
    });
    // editor@a.test is a Viewer in A-Prod
    expect((await reviewersAnswer('tenant_a', 'env_a_prod', EVERYONE)).can).toEqual(['owner@a.test', 'admin@a.test']);
    expect(await reviewersAnswer('tenant_b', 'env_b_dev', EVERYONE)).toEqual({ can: ['owner@b.test'], admins: ['owner@b.test'] });
  });

  it('never says whether an address is a platform super admin', async () => {
    expect((await reviewersAnswer('tenant_a', 'env_a_dev', ['super@loomwork.test'])).can).toEqual([]);
  });

  it('takes a list of at most 50 plausible addresses', () => {
    expect(cleanEmails([' A@x.test ', 'a@x.test', 'b@x.test'])).toEqual(['a@x.test', 'b@x.test']);
    for (const bad of [null, 'a@x.test', [1], ['not an address'], Array.from({ length: 51 }, (_, i) => `p${i}@x.test`), [`${'x'.repeat(320)}@x.test`]]) expect(cleanEmails(bad)).toBeNull();
  });
});

describe('the signed question from the CMS API', () => {
  it('is answered when the signature is right', async () => {
    const res = await question({ environment_id: 'env_a_dev', emails: ['editor@a.test', 'viewer@a.test', 'owner@b.test'] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ can: ['editor@a.test'], admins: ['owner@a.test', 'admin@a.test'] });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('signs its answer, bound to the question it answers', async () => {
    const body = { environment_id: 'env_a_dev', emails: ['editor@a.test'] };
    const asked = sign('env_a_dev', JSON.stringify(body));
    const res = await question(body, asked);
    const text = await res.text();
    expect(res.headers.get('x-loomwork-signature')).toBe(`v1=${createHmac('sha256', SECRET).update(`reviewers-answer:${asked}:${text}`).digest('hex')}`);
    expect(signReviewersAnswer(asked, text)).toBe(res.headers.get('x-loomwork-signature'));
    // Another question, or another answer, has another signature
    expect(signReviewersAnswer(sign('env_a_prod', JSON.stringify(body)), text)).not.toBe(res.headers.get('x-loomwork-signature'));
    expect(signReviewersAnswer(asked, text.replace('editor', 'viewer'))).not.toBe(res.headers.get('x-loomwork-signature'));
  });

  it('needs no session, and gives one answer (404) to everything that is not a signed question about a real environment', async () => {
    who.person = null;
    const body = { environment_id: 'env_a_dev', emails: ['editor@a.test'] };
    const raw = JSON.stringify(body);
    expect((await question(body)).status).toBe(200);
    const refused = [
      await question(body, null),
      await question(body, 'nonsense'),
      await question(body, sign('env_a_dev', raw, 'another-secret')),
      // Signed for another environment, or for another body
      await question(body, sign('env_b_dev', raw)),
      await question(body, sign('env_a_dev', JSON.stringify({ ...body, emails: ['owner@a.test'] }))),
      // Six minutes old, or from the future
      await question(body, sign('env_a_dev', raw, SECRET, Date.now() - 6 * 60_000)),
      await question(body, sign('env_a_dev', raw, SECRET, Date.now() + 6 * 60_000)),
      await question({ environment_id: 'no_such_environment', emails: ['editor@a.test'] }),
      await question({ environment_id: '../etc', emails: ['editor@a.test'] }, sign('../etc', JSON.stringify({ environment_id: '../etc', emails: ['editor@a.test'] }))),
      await question({ emails: ['editor@a.test'] }),
    ];
    const bodies = new Set<string>();
    for (const res of refused) {
      expect(res.status).toBe(404);
      bodies.add(await res.text());
    }
    expect(bodies.size).toBe(1);
  });

  it('answers nothing when the installation has no shared secret', async () => {
    vi.stubEnv('PROVISIONING_SECRET', '');
    const body = { environment_id: 'env_a_dev', emails: ['editor@a.test'] };
    expect((await question(body, sign('env_a_dev', JSON.stringify(body), ''))).status).toBe(404);
    expect(verifyReviewersQuestion(sign('env_a_dev', 'x', SECRET), 'env_a_dev', 'x', {})).toBe(false);
  });

  it('refuses a signed question whose list is not valid', async () => {
    expect((await question({ environment_id: 'env_a_dev', emails: 'editor@a.test' })).status).toBe(400);
    expect((await question({ environment_id: 'env_a_dev', emails: ['x'] })).status).toBe(400);
  });
});

describe('the designer\'s question', () => {
  const call = (body: object) => ask(new NextRequest('http://localhost:3801/api/reviewers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

  it.each(PERSON_NAMES.flatMap((person) => ENV_NAMES.map((env) => ({ person, env }))))('$person about $env', async ({ person, env }) => {
    who.person = person;
    const res = await call({ environment_id: ENVIRONMENTS[env].id, emails: ['editor@a.test', 'viewer@a.test', 'stranger@elsewhere.test'] });
    // Editors and above of that environment design pipelines; the read-only demo visitor never
    const allowed = holds(effectiveRole(person, env), 'EDITOR') && !PEOPLE[person].isDemoVisitor;
    expect(res.status).toBe(allowed ? 200 : 403);
    if (allowed && ENVIRONMENTS[env].tenantId === 'tenant_a') {
      expect(await res.json()).toEqual(env === 'aDev' ? { can: ['editor@a.test'], cannot: ['viewer@a.test', 'stranger@elsewhere.test'] } : { can: [], cannot: ['editor@a.test', 'viewer@a.test', 'stranger@elsewhere.test'] });
    }
  });

  it('needs a session, an environment and a valid list', async () => {
    who.person = null;
    expect((await call({ environment_id: 'env_a_dev', emails: ['editor@a.test'] })).status).toBe(401);
    who.person = 'aAdmin';
    expect((await call({ environment_id: 'no_such_environment', emails: ['editor@a.test'] })).status).toBe(403);
    expect((await call({ emails: ['editor@a.test'] })).status).toBe(403);
    expect((await call({ environment_id: 'env_a_dev', emails: [] })).status).toBe(200);
    expect((await call({ environment_id: 'env_a_dev', emails: 'editor@a.test' })).status).toBe(400);
  });
});
