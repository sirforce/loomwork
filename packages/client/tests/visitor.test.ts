import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { createClient, signVisitorClaims } from '../src/index.js';

const SECRET = 'lwv_test-secret-0123456789abcdef0123456789abcdef';

function recorder() {
  const calls: Array<{ url: string; init: RequestInit & Record<string, unknown> }> = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init: init as RequestInit & Record<string, unknown> });
    const body = url.includes('.txt') || url.includes('/feeds/') ? 'text' : JSON.stringify({ data: {}, meta: { count: 0, previous_page: null, next_page: null } });
    return new Response(body, { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}
const header = (call: { init: RequestInit }, name: string) => new Headers(call.init.headers).get(name);

describe('signVisitorClaims', () => {
  it('signs what the API checks: HS256, sub, access, aud, iat and exp, fifteen minutes by default', async () => {
    const now = 1_800_000_000_000;
    const token = await signVisitorClaims({ secret: SECRET, audience: 'env_1', subject: 'user-7', tags: ['members', 'gold', 'members'], now });
    const [head, body, signature] = token.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toEqual({ sub: 'user-7', access: ['members', 'gold'], aud: 'env_1', iat: 1_800_000_000, exp: 1_800_000_900 });
    expect(signature).toBe(createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url'));
    expect(token).not.toMatch(/[+/=]/);
  });

  it('takes a shorter life, and names of any script', async () => {
    const token = await signVisitorClaims({ secret: SECRET, audience: 'env_1', subject: 'Zoë 山田', tags: [], expiresInSeconds: 60, now: 0 });
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(payload).toMatchObject({ sub: 'Zoë 山田', access: [], iat: 0, exp: 60 });
  });

  it.each([
    ['no secret', { secret: '' }],
    ['no audience', { audience: '' }],
    ['no subject', { subject: '' }],
    ['tags that are not a list', { tags: 'members' as unknown as string[] }],
    ['a life over fifteen minutes', { expiresInSeconds: 901 }],
    ['a life of nothing', { expiresInSeconds: 0 }],
    ['a life that is not whole seconds', { expiresInSeconds: 1.5 }],
  ])('refuses %s', async (_name, over) => {
    await expect(signVisitorClaims({ secret: SECRET, audience: 'env_1', subject: 'u', tags: [], ...over })).rejects.toThrow(/signVisitorClaims/);
  });
});

describe('a client for one visitor', () => {
  const options = { baseUrl: 'https://cms.example', token: 'cms_read_0123456789abcdef0123456789abcdef' };

  it('sends the claims as a header on every kind of read, never in the address', async () => {
    const { calls, fetch } = recorder();
    const cms = createClient({ ...options, fetch }).withVisitor('aaa.bbb.ccc');
    await cms.pages.get('guide', 'x');
    await cms.pages.list('guide');
    await cms.pages.search('q');
    await cms.posts.list();
    await cms.posts.get('x');
    await cms.collections.list('faq');
    await cms.collections.many(['faq']);
    await cms.authors.list({ includeRecentPosts: true });
    await cms.categories.get('news', { includeRecentPosts: true });
    await cms.commerce.products();
    await cms.commerce.product('kettle');
    await cms.commerce.quote([{ sku: 'A', quantity: 1 }]);
    await cms.seo.llms();
    await cms.feeds.rss();
    expect(calls).toHaveLength(14);
    for (const call of calls) {
      expect(header(call, 'X-Loomwork-Visitor-Claims'), call.url).toBe('aaa.bbb.ccc');
      expect(header(call, 'Authorization'), call.url).toBe(`Bearer ${options.token}`);
      expect(call.url).not.toContain('aaa.bbb.ccc');
      expect(call.url).not.toContain('visitor');
      expect(call.init.cache, call.url).toBe('no-store');
    }
  });

  it('takes its responses out of a shared cache, whatever the client was set up with', async () => {
    const { calls, fetch } = recorder();
    const shared = createClient({ ...options, fetch, requestInit: { next: { revalidate: 300, tags: ['loomwork'] }, cache: 'force-cache', headers: { 'X-Site': 'one' } } });
    await shared.pages.get('guide', 'x');
    await shared.withVisitor('aaa.bbb.ccc').pages.get('guide', 'x');
    await shared.pages.get('guide', 'x', { visitorClaims: 'ddd.eee.fff' });
    expect(calls[0]!.init.next).toEqual({ revalidate: 300, tags: ['loomwork'] });
    expect(calls[0]!.init.cache).toBe('force-cache');
    expect(header(calls[0]!, 'X-Loomwork-Visitor-Claims')).toBeNull();
    for (const call of calls.slice(1)) {
      expect(call.init.next).toBeUndefined();
      expect(call.init.cache).toBe('no-store');
      expect(header(call, 'X-Site')).toBe('one');
    }
    expect(header(calls[2]!, 'X-Loomwork-Visitor-Claims')).toBe('ddd.eee.fff');
  });

  it('a visitor who is not signed in gets the plain client, and one visitor\'s client never leaks into another\'s', async () => {
    const { calls, fetch } = recorder();
    const cms = createClient({ ...options, fetch });
    const ann = cms.withVisitor('ann.ann.ann');
    await ann.withVisitor(null).pages.get('guide', 'x');
    await ann.withVisitor('').pages.get('guide', 'x');
    await cms.withVisitor(undefined).pages.get('guide', 'x');
    await ann.withVisitor('bob.bob.bob').pages.get('guide', 'x');
    await ann.pages.get('guide', 'x');
    await cms.pages.get('guide', 'x');
    expect(calls.map((c) => header(c, 'X-Loomwork-Visitor-Claims'))).toEqual([null, null, null, 'bob.bob.bob', 'ann.ann.ann', null]);
    // A per-request token wins over the client's
    await ann.posts.get('x', { visitorClaims: 'one.off.token' });
    expect(header(calls.at(-1)!, 'X-Loomwork-Visitor-Claims')).toBe('one.off.token');
  });
});
