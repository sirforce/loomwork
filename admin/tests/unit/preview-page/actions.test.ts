/** The preview page's four actions and its sign-in detour (spec 083, step 3) */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const api = vi.hoisted(() => ({
  checkPreview: vi.fn(), requestCode: vi.fn(), verifyCode: vi.fn(), sendFeedback: vi.fn(),
}));
const member = vi.hoisted(() => ({ memberFeedback: vi.fn(), openForMember: vi.fn() }));
vi.mock('@/lib/preview-page/api', async (original) => ({ ...(await original<typeof import('../../../src/lib/preview-page/api')>()), ...api }));
vi.mock('@/lib/preview-page/member', () => member);

import { POST as unlock } from '../../../src/app/preview/[token]/unlock/route';
import { POST as code } from '../../../src/app/preview/[token]/code/route';
import { POST as verify } from '../../../src/app/preview/[token]/verify/route';
import { POST as feedback } from '../../../src/app/preview/[token]/feedback/route';
import { GET as signIn } from '../../../src/app/preview/[token]/sign-in/route';
import { GET as back } from '../../../src/app/preview/return/route';
import { proofCookie, readKept, readProof, readReturn, returnCookie, PREVIEW_COOKIE, RETURN_COOKIE } from '../../../src/lib/preview-page/seal';

const TOKEN = 'T'.repeat(43);
const OTHER = 'U'.repeat(43);
const ORIGIN = 'https://admin.example.test';

const post = (action: string, body: unknown, opts: { cookie?: string; headers?: Record<string, string>; token?: string; raw?: string } = {}) => {
  const req = new NextRequest(`${ORIGIN}/preview/${opts.token ?? TOKEN}/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': '192.0.2.7', ...opts.headers },
    body: opts.raw ?? JSON.stringify(body),
  });
  if (opts.cookie) req.cookies.set(PREVIEW_COOKIE, opts.cookie);
  return req;
};
const setCookie = (res: Response) => res.headers.get('set-cookie') ?? '';
const sealedIn = (res: Response) => decodeURIComponent(/lw-preview=([^;]+)/.exec(setCookie(res))?.[1] ?? '');

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_SECRET', 'a-secret-for-tests-0123456789abcdef');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', ORIGIN);
  // One proxy in front: the reviewer's address is the last entry it added
  vi.stubEnv('ADMIN_TRUSTED_PROXY_HOPS', '1');
  for (const fn of [...Object.values(api), ...Object.values(member)]) fn.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('the password', () => {
  it('is kept, sealed, only once the API says it is right', async () => {
    api.checkPreview.mockResolvedValue({ ok: true });
    const res = await unlock(post('unlock', { password: 'correct horse battery' }));
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(api.checkPreview).toHaveBeenCalledWith(TOKEN, { password: 'correct horse battery' }, '192.0.2.7');
    const cookie = setCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=strict/i);
    expect(cookie).toContain(`Path=/preview/${TOKEN}`);
    expect(cookie).not.toContain('correct');
    expect(readProof(TOKEN, sealedIn(res))).toEqual({ password: 'correct horse battery' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('is not kept when wrong, and each refusal has its own answer', async () => {
    api.checkPreview.mockResolvedValue({ ok: false, kind: 'needs', needs: 'password' });
    const wrong = await unlock(post('unlock', { password: 'wrong horse' }));
    expect([wrong.status, await wrong.json(), setCookie(wrong)]).toEqual([401, { ok: false, problem: 'wrong' }, '']);

    api.checkPreview.mockResolvedValue({ ok: false, kind: 'limited', retryAfter: 840 });
    const locked = await unlock(post('unlock', { password: 'correct horse battery' }));
    expect([locked.status, await locked.json(), setCookie(locked)]).toEqual([429, { ok: false, problem: 'limited', retry_after: 840 }, '']);

    for (const [kind, status, problem] of [['expired', 410, 'expired'], ['gone', 404, 'gone'], ['unavailable', 503, 'unavailable']] as const) {
      api.checkPreview.mockResolvedValue({ ok: false, kind });
      const res = await unlock(post('unlock', { password: 'correct horse battery' }));
      expect([res.status, await res.json()]).toEqual([status, { ok: false, problem }]);
    }
  });

  it('is kept when right and the link still asks for a code', async () => {
    api.checkPreview.mockResolvedValue({ ok: false, kind: 'needs', needs: 'email_verification' });
    const res = await unlock(post('unlock', { password: 'correct horse battery' }));
    expect(await res.json()).toEqual({ ok: true, next: 'code' });
    expect(readProof(TOKEN, sealedIn(res))).toEqual({ password: 'correct horse battery' });
  });

  it('is never asked of the API when it is missing, too long or not text', async () => {
    for (const body of [{}, { password: '' }, { password: 12 }, { password: 'x'.repeat(201) }, []]) {
      const res = await unlock(post('unlock', body));
      expect(res.status).toBe(400);
    }
    expect((await unlock(post('unlock', null, { raw: '{not json' }))).status).toBe(400);
    expect((await unlock(post('unlock', null, { raw: JSON.stringify({ password: 'x'.repeat(9000) }) }))).status).toBe(413);
    expect(api.checkPreview).not.toHaveBeenCalled();
  });

  it('a body that is too long is refused by its declared length before a byte is read, and cut off when it lies', async () => {
    let read = 0;
    const endless = () => new ReadableStream<Uint8Array>({ pull(controller) { read += 1; controller.enqueue(new TextEncoder().encode('x'.repeat(4000))); } });
    const request = (headers: Record<string, string>) => new NextRequest(`${ORIGIN}/preview/${TOKEN}/unlock`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: endless(), duplex: 'half' } as never);
    const declared = request({ 'content-length': '900000' });
    await new Promise((r) => setTimeout(r, 5));
    // (a stream fills its first chunk by itself)
    const filled = read;
    expect((await unlock(declared)).status).toBe(413);
    expect(read).toBe(filled);
    read = 0;
    expect((await unlock(request({}))).status).toBe(413);
    // Stopped soon after the limit, not at the end of what was sent (there is no end)
    expect(read).toBeLessThan(8);
    expect(api.checkPreview).not.toHaveBeenCalled();
  });

  it('says so when the server has no secret to seal with, and keeps nothing', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', '');
    api.checkPreview.mockResolvedValue({ ok: true });
    const res = await unlock(post('unlock', { password: 'correct horse battery' }));
    expect([res.status, await res.json(), setCookie(res)]).toEqual([500, { ok: false, problem: 'not-set-up' }, '']);
  });
});

describe('requests from elsewhere', () => {
  it('are refused by the action itself, whatever the middleware did', async () => {
    api.checkPreview.mockResolvedValue({ ok: true });
    api.sendFeedback.mockResolvedValue({ ok: true });
    for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'content-type': 'text/plain' }, { 'content-type': 'application/x-www-form-urlencoded' }] as Array<Record<string, string>>) {
      expect((await unlock(post('unlock', { password: 'correct horse battery' }, { headers }))).status).toBeGreaterThanOrEqual(403);
      expect((await feedback(post('feedback', { feedback: 'approved' }, { headers }))).status).toBeGreaterThanOrEqual(403);
    }
    expect(api.checkPreview).not.toHaveBeenCalled();
    expect(api.sendFeedback).not.toHaveBeenCalled();
  });
});

describe('the emailed code', () => {
  it('asks for one with the same answer whoever asks', async () => {
    api.requestCode.mockResolvedValue({ ok: true });
    const res = await code(post('code', { email: '  Reviewer@Partner.TEST ' }));
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(api.requestCode).toHaveBeenCalledWith(TOKEN, 'reviewer@partner.test', '192.0.2.7');
    for (const email of ['', 'nope', 'a@b', 12, `${'x'.repeat(250)}@b.test`]) expect((await code(post('code', { email }))).status).toBe(400);
    expect(api.requestCode).toHaveBeenCalledTimes(1);
    api.requestCode.mockResolvedValue({ ok: false, kind: 'limited', retryAfter: 600 });
    expect(await (await code(post('code', { email: 'a@b.test' }))).json()).toEqual({ ok: false, problem: 'limited', retry_after: 600 });
  });

  it('keeps the pass the API gives, sealed, until the pass ends, with the password already shown', async () => {
    const until = new Date(Date.now() + 3600_000);
    api.verifyCode.mockResolvedValue({ ok: true, pass: 'v1.link.mail.1.mac', until });
    const had = proofCookie(TOKEN, { password: 'correct horse battery' })!.value;
    const res = await verify(post('verify', { email: 'a@b.test', code: ' 123-456. ' }, { cookie: had }));
    expect(await res.json()).toEqual({ ok: true });
    expect(api.verifyCode).toHaveBeenCalledWith(TOKEN, 'a@b.test', '123456', '192.0.2.7');
    expect(readProof(TOKEN, sealedIn(res))).toEqual({ password: 'correct horse battery', pass: 'v1.link.mail.1.mac' });
    const maxAge = Number(/Max-Age=(\d+)/i.exec(setCookie(res))![1]);
    expect(maxAge).toBeGreaterThan(3590);
    expect(maxAge).toBeLessThanOrEqual(3600);
    expect(setCookie(res)).not.toContain('v1.link');
  });

  it('has one answer for a code that did not work, and keeps nothing', async () => {
    api.verifyCode.mockResolvedValue({ ok: false, kind: 'wrong' });
    const res = await verify(post('verify', { email: 'a@b.test', code: '000000' }));
    expect([res.status, await res.json(), setCookie(res)]).toEqual([400, { ok: false, problem: 'wrong' }, '']);
    for (const body of [{ email: 'a@b.test', code: '12345' }, { email: 'a@b.test', code: 'abcdef' }, { email: 'nope', code: '123456' }, { code: '123456' }]) expect((await verify(post('verify', body))).status).toBe(400);
    expect(api.verifyCode).toHaveBeenCalledTimes(1);
  });
});

describe('the response', () => {
  const ID = 'cmabcdefghij0123456789xyz';
  it('goes to the API with what the reviewer has shown for this link', async () => {
    api.sendFeedback.mockResolvedValue({ ok: true, responseId: ID });
    const cookie = proofCookie(TOKEN, { pass: 'v1.p' })!.value;
    const res = await feedback(post('feedback', { feedback: 'changes_requested', comment: '  Shorter headline  ', name: 'Mallory' }, { cookie }));
    expect([res.status, await res.json()]).toEqual([201, { ok: true }]);
    // Known by a verified address: no name is taken from the form, and nothing more is kept
    expect(api.sendFeedback).toHaveBeenCalledWith(TOKEN, { pass: 'v1.p' }, { feedback: 'changes_requested', comment: 'Shorter headline' }, '192.0.2.7');
    expect(setCookie(res)).toBe('');
    expect(member.memberFeedback).not.toHaveBeenCalled();
  });

  it('an anonymous reviewer may give a name; the id of their response is kept, sealed, so that they can change it', async () => {
    api.sendFeedback.mockResolvedValue({ ok: true, responseId: ID });
    const first = await feedback(post('feedback', { feedback: 'changes_requested', comment: 'Shorter', name: `  Sam from Legal ${'x'.repeat(200)}` }));
    expect(await first.json()).toEqual({ ok: true });
    expect(api.sendFeedback).toHaveBeenCalledWith(TOKEN, {}, { feedback: 'changes_requested', comment: 'Shorter', name: `Sam from Legal ${'x'.repeat(85)}` }, '192.0.2.7');
    const cookie = setCookie(first);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toContain(`Path=/preview/${TOKEN}`);
    expect(cookie).not.toContain(ID);
    expect(readKept(TOKEN, sealedIn(first))).toEqual({ response: ID });

    // The same browser again: its response is replaced, and the page is told so
    api.sendFeedback.mockClear();
    const again = await feedback(post('feedback', { feedback: 'approved' }, { cookie: sealedIn(first) }));
    expect(api.sendFeedback).toHaveBeenCalledWith(TOKEN, {}, { feedback: 'approved', response_id: ID }, '192.0.2.7');
    expect(await again.json()).toEqual({ ok: true, changed: true });
    // The API made a new one after all (the old one is gone): not said to be a change, and the new id is kept
    api.sendFeedback.mockResolvedValue({ ok: true, responseId: 'cmzzzzzzzzzz0123456789new' });
    const other = await feedback(post('feedback', { feedback: 'approved' }, { cookie: sealedIn(first) }));
    expect(await other.json()).toEqual({ ok: true });
    expect(readKept(TOKEN, sealedIn(other))).toEqual({ response: 'cmzzzzzzzzzz0123456789new' });
  });

  it('keeps the password with the response\'s id, and uses neither for another link', async () => {
    api.sendFeedback.mockResolvedValue({ ok: true, responseId: ID });
    const res = await feedback(post('feedback', { feedback: 'approved' }, { cookie: proofCookie(TOKEN, { password: 'correct horse battery' })!.value }));
    expect(readKept(TOKEN, sealedIn(res))).toEqual({ password: 'correct horse battery', response: ID });
    api.sendFeedback.mockResolvedValue({ ok: false, kind: 'needs', needs: 'password' });
    const cookie = proofCookie(OTHER, { password: 'the other link', response: ID })!.value;
    const wrong = await feedback(post('feedback', { feedback: 'approved' }, { cookie }));
    expect(api.sendFeedback).toHaveBeenLastCalledWith(TOKEN, {}, { feedback: 'approved' }, '192.0.2.7');
    expect([wrong.status, await wrong.json()]).toEqual([401, { ok: false, problem: 'wrong' }]);
  });

  it('checks the verdict and the length before anything is sent', async () => {
    for (const body of [{}, { feedback: 'great' }, { feedback: 1 }]) expect(await (await feedback(post('feedback', body))).json()).toEqual({ ok: false, problem: 'choose' });
    expect(await (await feedback(post('feedback', { feedback: 'approved', comment: 'x'.repeat(2001) }))).json()).toEqual({ ok: false, problem: 'too-long' });
    expect(api.sendFeedback).not.toHaveBeenCalled();
  });

  it('says when the link is full, limited or gone', async () => {
    api.sendFeedback.mockResolvedValue({ ok: false, kind: 'full' });
    expect(await (await feedback(post('feedback', { feedback: 'approved' }))).json()).toEqual({ ok: false, problem: 'full' });
    api.sendFeedback.mockResolvedValue({ ok: false, kind: 'limited', retryAfter: 60 });
    expect((await feedback(post('feedback', { feedback: 'approved' }))).status).toBe(429);
    api.sendFeedback.mockResolvedValue({ ok: false, kind: 'gone' });
    expect((await feedback(post('feedback', { feedback: 'approved' }))).status).toBe(404);
  });

  it('asks about a session only when the API says the link is for the team, and sends no name of its own for a member', async () => {
    api.sendFeedback.mockResolvedValue({ ok: false, kind: 'needs', needs: 'login' });
    member.memberFeedback.mockResolvedValue({ ok: true });
    const res = await feedback(post('feedback', { feedback: 'approved', name: 'Somebody else' }));
    expect(res.status).toBe(201);
    expect(member.memberFeedback).toHaveBeenCalledWith(TOKEN, expect.anything(), { feedback: 'approved' });
    member.memberFeedback.mockResolvedValue({ ok: false, why: 'signed-out' });
    expect(await (await feedback(post('feedback', { feedback: 'approved' }))).json()).toEqual({ ok: false, problem: 'sign-in' });
    member.memberFeedback.mockResolvedValue({ ok: false, why: 'not-a-member' });
    expect(await (await feedback(post('feedback', { feedback: 'approved' }))).json()).toEqual({ ok: false, problem: 'sign-in' });
  });
});

describe('signing in for a team link', () => {
  it('goes to the sign-in page without the link in the address, and comes back by a sealed cookie', async () => {
    api.checkPreview.mockResolvedValue({ ok: false, kind: 'needs', needs: 'login' });
    const res = await signIn(new NextRequest(`${ORIGIN}/preview/${TOKEN}/sign-in`));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/login?callbackUrl=%2Fpreview%2Freturn');
    const cookie = setCookie(res);
    expect(cookie).not.toContain(TOKEN);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toContain('Path=/preview/return');
    const sealed = decodeURIComponent(/lw-preview-return=([^;]+)/.exec(cookie)![1]!);
    expect(readReturn(sealed)).toBe(TOKEN);

    const request = new NextRequest(`${ORIGIN}/preview/return`);
    request.cookies.set(RETURN_COOKIE, sealed);
    const returned = await back(request);
    expect([returned.status, returned.headers.get('location')]).toEqual([303, `/preview/${TOKEN}`]);
    // Read once: it is removed
    expect(setCookie(returned)).toMatch(/lw-preview-return=;.*Max-Age=0/i);
    expect(returned.headers.get('cache-control')).toBe('no-store');
  });

  it('only for a link the API says needs a sign-in: any other address leads back to its page, with no cookie', async () => {
    for (const checked of [{ ok: true }, { ok: false, kind: 'needs', needs: 'password' }, { ok: false, kind: 'gone' }, { ok: false, kind: 'expired' }, { ok: false, kind: 'unavailable' }]) {
      api.checkPreview.mockResolvedValue(checked);
      const res = await signIn(new NextRequest(`${ORIGIN}/preview/${TOKEN}/sign-in`));
      expect([res.status, res.headers.get('location'), setCookie(res)]).toEqual([303, `/preview/${TOKEN}`, '']);
    }
  });

  it('leads to the dashboard, never elsewhere, without a cookie it sealed itself', async () => {
    for (const value of [undefined, 'junk', returnCookie(TOKEN, { BETTER_AUTH_SECRET: 'someone-elses-secret-0123456789abc' })!.value]) {
      const request = new NextRequest(`${ORIGIN}/preview/return`);
      if (value) request.cookies.set(RETURN_COOKIE, value);
      expect((await back(request)).headers.get('location')).toBe('/dashboard');
    }
  });
});
