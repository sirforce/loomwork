import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * /open/<environment id>/<page>: links the API puts in emails (form reviews, note mentions). The Admin shows the
 * active environment, so the link selects the environment for the signed-in member first, then opens the page.
 */
const state = vi.hoisted(() => ({ signedIn: true, allowed: true }));
const prisma = vi.hoisted(() => ({
  environment: { findUnique: vi.fn() },
  session: { update: vi.fn() },
}));
vi.mock('../../../src/lib/db', () => ({ prisma }));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => (state.signedIn ? { user: { id: 'u-1', email: 'chef@example.com' }, session: { id: 's-1' } } : null)),
    },
  },
}));
vi.mock('../../../src/lib/permissions', () => ({
  checkPermission: vi.fn(async () => (state.allowed ? { allowed: true, role: 'VIEWER' } : { allowed: false, role: null, reason: 'Not a member of this tenant' })),
}));

import { GET } from '../../../src/app/open/[environmentId]/[...path]/route';
import { checkPermission } from '../../../src/lib/permissions';
import { safeCallbackUrl } from '../../../src/lib/safe-callback';

const go = (environmentId: string, path: string[]) =>
  GET(new NextRequest(`http://localhost:3801/open/${environmentId}/${path.join('/')}`), {
    params: Promise.resolve({ environmentId, path }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.signedIn = true;
  state.allowed = true;
  prisma.environment.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === 'env-1' ? { id: 'env-1', tenantId: 't-1' } : null
  );
});

describe('/open/<environment>/<page>', () => {
  it('selects the environment for this session and opens the page', async () => {
    const res = await go('env-1', ['content', 'forms', 'f1', 'entries', 's1']);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/content/forms/f1/entries/s1');
    expect(checkPermission).toHaveBeenCalledWith('u-1', 't-1', 'env-1', 'VIEWER');
    expect(prisma.session.update).toHaveBeenCalledWith({
      where: { id: 's-1' },
      data: { activeTenantId: 't-1', activeEnvironmentId: 'env-1' },
    });
  });

  it('sends people who are signed out to sign in, and back here afterwards', async () => {
    state.signedIn = false;
    const res = await go('env-1', ['content', 'forms', 'f1', 'entries', 's1']);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`/login?callbackUrl=${encodeURIComponent('/open/env-1/content/forms/f1/entries/s1')}`);
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('refuses people without a role in the environment, and changes nothing', async () => {
    state.allowed = false;
    const res = await go('env-1', ['content', 'forms', 'f1', 'entries', 's1']);
    expect(res.status).toBe(403);
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown environment', async () => {
    expect((await go('env-x', ['content', 'forms'])).status).toBe(404);
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('only opens Admin pages: no other sites, no odd segments', async () => {
    for (const path of [['admin', 'users'], ['api', 'cms', 'pages'], ['content', '..', 'x'], ['content', 'a b'], ['', 'evil.example'], []]) {
      const res = await go('env-1', path);
      expect(res.status).toBe(404);
    }
    expect(prisma.session.update).not.toHaveBeenCalled();
  });
});

describe('safeCallbackUrl', () => {
  it('keeps same-site paths', () => {
    expect(safeCallbackUrl('/open/env-1/content/forms/f1/entries/s1')).toBe('/open/env-1/content/forms/f1/entries/s1');
    expect(safeCallbackUrl('/content/pages?x=1')).toBe('/content/pages?x=1');
  });

  it('falls back to the dashboard for anything else', () => {
    for (const bad of [null, undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/login']) {
      expect(safeCallbackUrl(bad)).toBe('/dashboard');
    }
  });
});
