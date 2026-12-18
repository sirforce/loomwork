/** Short links only ever point at a path on the Admin UI itself, checked when created and again when followed. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { safeShortLinkTarget, validExpiresInDays } from '../../../src/lib/short-links/target';

const createShortLink = vi.fn();
const resolveShortLink = vi.fn();
const isDemoVisitor = vi.fn();
vi.mock('../../../src/lib/short-links/short-link-service', () => ({
  createShortLink: (...a: unknown[]) => createShortLink(...a),
  resolveShortLink: (...a: unknown[]) => resolveShortLink(...a),
  listUserShortLinks: vi.fn(async () => []),
}));
vi.mock('../../../src/lib/db', () => ({ prisma: {} }));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'u-1', email: 'ada@example.com' }, session: { id: 's-1' } })) } } }));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock('../../../src/lib/demo-visitor', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  isDemoVisitor: (...a: unknown[]) => isDemoVisitor(...a),
}));

import { POST } from '../../../src/app/api/short-links/route';
import { GET as follow } from '../../../src/app/go/[code]/route';

const ORIGIN = 'https://admin.example.com';

describe('safeShortLinkTarget', () => {
  it('accepts paths on this site, with query and hash', () => {
    expect(safeShortLinkTarget('/content/pages/landing/home', ORIGIN)).toBe('/content/pages/landing/home');
    expect(safeShortLinkTarget('/t/acme/e/production/content/posts?tab=seo#title', ORIGIN)).toBe('/t/acme/e/production/content/posts?tab=seo#title');
    expect(safeShortLinkTarget('/', ORIGIN)).toBe('/');
  });

  it.each([
    ['a protocol-relative URL', '//evil.example/login'],
    ['a backslash host', '/\\evil.example'],
    ['a backslash anywhere', '/content\\..\\x'],
    ['mixed slashes', '/\\/evil.example'],
    ['an absolute URL', 'https://evil.example/'],
    ['a scheme', 'javascript:alert(1)'],
    ['no leading slash', 'content/pages'],
    ['a tab that browsers strip', '/\t/evil.example'],
    ['a newline that browsers strip', '/\n/evil.example'],
    ['a carriage return (header splitting)', '/x\r\nSet-Cookie: a=b'],
    ['a null byte', '/x\u0000'],
    ['an encoded slash pair that a proxy may decode', '/%2F%2Fevil.example'],
    ['an encoded backslash', '/%5Cevil.example'],
    ['an empty string', ''],
    ['whitespace first', ' /content'],
  ])('refuses %s', (_name, value) => {
    expect(safeShortLinkTarget(value, ORIGIN)).toBeNull();
  });

  it('refuses anything that is not a string, and very long targets', () => {
    expect(safeShortLinkTarget(undefined, ORIGIN)).toBeNull();
    expect(safeShortLinkTarget({ toString: () => '/x' }, ORIGIN)).toBeNull();
    expect(safeShortLinkTarget(['/x'], ORIGIN)).toBeNull();
    expect(safeShortLinkTarget('/' + 'a'.repeat(3000), ORIGIN)).toBeNull();
  });
});

describe('validExpiresInDays', () => {
  it('accepts nothing, or whole days up to a year', () => {
    expect(validExpiresInDays(undefined)).toBe(true);
    expect(validExpiresInDays(null)).toBe(true);
    expect(validExpiresInDays(1)).toBe(true);
    expect(validExpiresInDays(365)).toBe(true);
  });
  it.each([0, -1, 366, 1.5, '7', Number.NaN, Number.POSITIVE_INFINITY, 1e12])('refuses %s', (v) => {
    expect(validExpiresInDays(v)).toBe(false);
  });
});

const post = (body: unknown) =>
  new NextRequest(`${ORIGIN}/api/short-links`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

describe('POST /api/short-links', () => {
  beforeEach(() => {
    createShortLink.mockReset().mockResolvedValue({ id: 'sl-1', code: 'AbCd2345', targetUrl: '/content/pages' });
    isDemoVisitor.mockReset().mockResolvedValue(false);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('stores a path on this site', async () => {
    const res = await POST(post({ targetUrl: '/content/pages' }));
    expect(res.status).toBe(201);
    expect(createShortLink).toHaveBeenCalledWith('/content/pages', 'u-1', undefined);
  });

  it.each(['//evil.example/login', '/\\evil.example', 'https://evil.example', 42, ['/x'], null])('refuses %s', async (targetUrl) => {
    const res = await POST(post({ targetUrl }));
    expect(res.status).toBe(400);
    expect(createShortLink).not.toHaveBeenCalled();
  });

  it('refuses an unbounded expiry', async () => {
    expect((await POST(post({ targetUrl: '/x', expiresInDays: 1e9 }))).status).toBe(400);
    expect((await POST(post({ targetUrl: '/x', expiresInDays: -3 }))).status).toBe(400);
    expect(createShortLink).not.toHaveBeenCalled();
  });

  it('refuses the read-only demo visitor', async () => {
    isDemoVisitor.mockResolvedValue(true);
    const res = await POST(post({ targetUrl: '/content/pages' }));
    expect(res.status).toBe(403);
    expect(createShortLink).not.toHaveBeenCalled();
  });
});

describe('GET /go/<code>', () => {
  const go = () => follow(new NextRequest(`${ORIGIN}/go/AbCd2345`), { params: Promise.resolve({ code: 'AbCd2345' }) });

  it('redirects to the stored path with a relative Location', async () => {
    resolveShortLink.mockResolvedValue('/content/pages/landing/home?x=1');
    const res = await go();
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/content/pages/landing/home?x=1');
  });

  it.each(['//evil.example/login', '/\\evil.example', 'https://evil.example/'])('never follows a stored off-site target: %s', async (stored) => {
    resolveShortLink.mockResolvedValue(stored);
    const res = await go();
    expect(res.headers.get('location')).toBe('/link-not-found');
  });

  it('sends unknown codes to the not-found page', async () => {
    resolveShortLink.mockResolvedValue(null);
    expect((await go()).headers.get('location')).toBe('/link-not-found');
  });
});
