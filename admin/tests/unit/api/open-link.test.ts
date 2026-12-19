import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * /open/<environment id>/<page>: links the API puts in emails (form reviews, note mentions). The Admin shows the
 * active environment, so the link selects the environment for the signed-in member first, then opens the page.
 */
const state = vi.hoisted(() => ({ signedIn: true, allowed: true, twoFactor: null as null | { action: string; reason: string; url: string }, asked: [] as string[] }));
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
// Spec 069: the rule for entering a tenant; here it answers what a test tells it to
vi.mock('../../../src/lib/two-factor/gate', () => ({
  sessionToken: () => 'session-token',
  tenantEntryRefusal: vi.fn(async (_token: string, tenantId: string) => {
    state.asked.push(tenantId);
    return state.twoFactor;
  }),
}));
vi.mock('../../../src/lib/permissions', () => ({
  checkPermission: vi.fn(async () => (state.allowed ? { allowed: true, role: 'VIEWER' } : { allowed: false, role: null, reason: 'Not a member of this tenant' })),
}));

import { GET } from '../../../src/app/open/[environmentId]/[...path]/route';
import { checkPermission } from '../../../src/lib/permissions';
import { safeCallbackUrl } from '../../../src/lib/safe-callback';

const go = (environmentId: string, path: string[], query = '') =>
  GET(new NextRequest(`http://localhost:3801/open/${environmentId}/${path.join('/')}${query}`), {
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
    for (const path of [['admin', 'users'], ['api', 'cms', 'pages'], ['content', '..', 'x'], ['content', '.'], ['content', 'a/b'], ['content', 'a\\b'], ['content', 'a\nb'], ['content', ''], ['', 'evil.example'], []]) {
      const res = await go('env-1', path);
      expect(res.status).toBe(404);
    }
    expect(prisma.session.update).not.toHaveBeenCalled();
  });
});

// Spec 071: the link in a note mention mail
describe('a review note link', () => {
  it('opens the editor with the note, and carries nothing else of the query string', async () => {
    const res = await go('env-1', ['content', 'pages', 'landing', 'launch'], '?note=cmxnote0000000000000000001&utm_source=mail&next=https://evil.example');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/content/pages/landing/launch?note=cmxnote0000000000000000001');
  });

  it.each(['../x', 'a b', 'a/b', 'a&b=1', 'x'.repeat(41), '', '<script>'])('drops a note id of %j', async (note) => {
    const res = await go('env-1', ['content', 'posts', 'news'], `?note=${encodeURIComponent(note)}`);
    expect(res.headers.get('location')).toBe('/content/posts/news');
  });

  it('opens a page without a type (its editor is at /content/pages/*/<slug>) and a slug of 255 characters', async () => {
    const res = await go('env-1', ['content', 'pages', '*', 'about'], '?note=n1');
    expect([res.status, res.headers.get('location')]).toEqual([303, '/content/pages/*/about?note=n1']);
    const slug = 'a'.repeat(255);
    expect((await go('env-1', ['content', 'collections', 'menu', slug])).headers.get('location')).toBe(`/content/collections/menu/${slug}`);
    expect((await go('env-1', ['content', 'pages', 'a'.repeat(256)])).status).toBe(404);
  });

  it('still opens only Admin pages: never an area or an environment it does not know', async () => {
    for (const [environment, path] of [['env-1', ['*', 'pages']], ['*', ['content', 'pages']], ['env 1', ['content', 'pages']], ['e'.repeat(101), ['content', 'pages']]] as Array<[string, string[]]>) {
      expect((await go(environment, path)).status).toBe(404);
    }
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('opens items whose slug has dots, spaces or accents, encoded so that the address stays one path on this site', async () => {
    const open = async (path: string[]) => (await go('env-1', path, '?note=n1')).headers.get('location');
    expect(await open(['content', 'posts', '2026.launch'])).toBe('/content/posts/2026.launch?note=n1');
    expect(await open(['content', 'posts', 'v2.0 launch é'])).toBe('/content/posts/v2.0%20launch%20%C3%A9?note=n1');
    // Characters that would start a query, a fragment or another host are only ever part of the one segment
    const odd = await GET(new NextRequest('http://localhost:3801/open/env-1/content/posts/a%3Fb%23c?note=n1'), { params: Promise.resolve({ environmentId: 'env-1', path: ['content', 'posts', 'a?b#c'] }) });
    expect(odd.headers.get('location')).toBe('/content/posts/a%3Fb%23c?note=n1');
    expect(await open(['content', 'posts', '%2e%2e'])).toBe('/content/posts/%252e%252e?note=n1');
    expect(await open(['content', '@evil.example'])).toBe('/content/%40evil.example?note=n1');
    for (const location of [await open(['content', 'posts', 'x:y']), await open(['content', 'https:', 'evil.example'])]) expect(location!.startsWith('/content/')).toBe(true);
  });

  it('keeps the note through sign-in; an action link wins over a note', async () => {
    const TOKEN = `v1.1800000000.${'a'.repeat(43)}`;
    const both = await go('env-1', ['content', 'forms', 'f1', 'entries', 's1'], `?note=n1&decide=approve&t=${TOKEN}`);
    expect(both.headers.get('location')).toBe(`/content/forms/f1/entries/s1?decide=approve&t=${TOKEN}`);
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

  // Spec 068: an email action link. Opening it decides nothing; the page it leads to asks for a confirmation.
  describe('a review action link', () => {
    const TOKEN = `v1.1800000000.${'a'.repeat(43)}`;
    const entry = ['content', 'forms', 'f1', 'entries', 's1'];

    it('carries the outcome and its token to the page, and nothing else of the query string', async () => {
      const res = await go('env-1', entry, `?decide=escalate&t=${TOKEN}&utm_source=mail&next=https://evil.example`);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(`/content/forms/f1/entries/s1?decide=escalate&t=${TOKEN}`);
    });

    it('drops both when either is missing or malformed', async () => {
      for (const query of [`?decide=escalate`, `?t=${TOKEN}`, `?decide=<script>&t=${TOKEN}`, '?decide=approve&t=not-a-token', `?decide=approve&t=${TOKEN}extra`]) {
        const res = await go('env-1', entry, query);
        expect([query, res.headers.get('location')]).toEqual([query, '/content/forms/f1/entries/s1']);
      }
    });

    it('keeps them through sign-in', async () => {
      state.signedIn = false;
      const res = await go('env-1', entry, `?decide=approve&t=${TOKEN}`);
      const login = new URL(res.headers.get('location')!, 'http://localhost:3801');
      expect(login.pathname).toBe('/login');
      const back = safeCallbackUrl(login.searchParams.get('callbackUrl'));
      expect(back).toBe(`/open/env-1/content/forms/f1/entries/s1?decide=approve&t=${TOKEN}`);
    });

    it('still refuses someone with no access to the environment, and changes nothing', async () => {
      state.allowed = false;
      const res = await go('env-1', entry, `?decide=approve&t=${TOKEN}`);
      expect(res.status).toBe(403);
      expect(prisma.session.update).not.toHaveBeenCalled();
    });
  });
});

// Spec 069
describe('a link into a tenant that requires two-factor sign-in', () => {
  beforeEach(() => {
    state.signedIn = true;
    state.allowed = true;
    state.twoFactor = null;
    state.asked.length = 0;
    prisma.session.update.mockClear();
    prisma.environment.findUnique.mockResolvedValue({ id: 'env-1', tenantId: 'tenant-1' });
  });

  it('does not put the session in that tenant: it goes to the page that settles it, and back to the link', async () => {
    state.twoFactor = { action: 'enrol', reason: 'This tenant requires two-factor sign-in', url: '/two-factor/setup' };
    const res = await go('env-1', ['content', 'forms', 'f1']);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`/two-factor/setup?callbackUrl=${encodeURIComponent('/open/env-1/content/forms/f1')}`);
    expect(state.asked).toEqual(['tenant-1']);
    expect(prisma.session.update).not.toHaveBeenCalled();
    state.twoFactor = { action: 'verify', reason: 'x', url: '/two-factor' };
    expect((await go('env-1', ['content', 'forms', 'f1'])).headers.get('location')).toMatch(/^\/two-factor\?callbackUrl=/);
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('is not asked for someone who has no access to the environment anyway', async () => {
    state.allowed = false;
    state.twoFactor = { action: 'enrol', reason: 'x', url: '/two-factor/setup' };
    expect((await go('env-1', ['content', 'forms', 'f1'])).status).toBe(403);
    expect(state.asked).toEqual([]);
  });
});

describe('where to go after signing in', () => {
  it('never leaves the site: an address a browser would read as another host falls back', () => {
    for (const bad of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/a\\b', '/\u0000x', '//evil.example', '/\\evil.example', 'https://evil.example', 'evil']) {
      expect(safeCallbackUrl(bad), JSON.stringify(bad)).toBe('/dashboard');
    }
    expect(safeCallbackUrl(decodeURIComponent('/%09/evil.example'))).toBe('/dashboard');
    expect(safeCallbackUrl('/content/pages?tab=1')).toBe('/content/pages?tab=1');
  });
});
