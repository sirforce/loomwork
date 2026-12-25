/**
 * Preview links against the real database (spec 051): made and read inside one environment, opened by people
 * without an account, and gated for real when a link is limited to an email list or carries a password.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { previewService, setPreviewMailer, signViewerPass, hashCode, visitorHash, CODE_ATTEMPTS, PASSWORD_FAILURES, LINK_PASSWORD_FAILURES, MAX_VIEW_ROWS } from '../../src/modules/preview/preview.service.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { createAccessFixture, createPageType, type AccessFixture, type PersonName, type EnvName } from './fixtures.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

describe('preview links (database)', () => {
  let fx: AccessFixture;
  let pageId: string;
  let mail: { to: string; subject: string; text: string }[];
  let ip = 0;

  const call = (person: PersonName | 'key', method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown, env: EnvName = 'aDev') =>
    app.inject({ method, url, headers: person === 'key' ? fx.bearer(fx.env[env].write) : fx.as(person, env)!, ...(payload !== undefined && { payload: payload as object }) });
  /** A reviewer with no account; each call from a fresh address so the per-address limits do not interfere */
  const visit = async (method: 'GET' | 'POST', url: string, opts: { payload?: object; headers?: Record<string, string>; from?: string } = {}) => {
    const res = await app.inject({ method, url, remoteAddress: opts.from ?? `198.51.100.${(ip = (ip % 250) + 1)}`, ...(opts.headers && { headers: opts.headers }), ...(opts.payload && { payload: opts.payload }) });
    // (Spec 083: the answer to verify-email does not wait for the mail)
    await previewService.settled();
    return res;
  };
  /** The same, under a name a describe can still reach after it has its own `visit` */
  const anyone = visit;
  const make = async (body: object, person: PersonName | 'key' = 'aEditor') => {
    const res = await call(person, 'POST', `/v2/content/page/${pageId}/preview/`, body);
    expect(res.statusCode).toBe(201);
    const data = res.json().data;
    return { ...data, path: new URL(data.preview_url).pathname as string, token: data.preview_url.split('/').pop() as string };
  };
  const codeFrom = (message: { text: string }) => /\b(\d{6})\b/.exec(message.text)![1]!;

  beforeEach(async () => {
    fx = await createAccessFixture();
    mail = [];
    setPreviewMailer(async (m) => void mail.push(m));
    await createPageType(fx.env.aDev.id);
    await call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug: 'launch', status: 'draft', fields: { headline: 'Secret launch' } });
    pageId = (await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } })).id;
  });

  it('shows a draft to anyone with a public link, and counts the view', async () => {
    const link = await make({ access_type: 'public', title: 'For the board', message: 'Comments by Friday' });
    expect(link).toMatchObject({
      access_type: 'public', password_protected: false, expired: false, view_count: 0, title: 'For the board',
      content: { type: 'page', id: pageId }, created_by: { type: 'admin_user', id: 'usr_a_editor', email: 'editor@a.test' },
    });
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(link.expires_at).getTime() - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);

    const res = await visit('GET', link.path);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({
      content_type: 'page', content_id: pageId, status: 'draft', slug: 'launch', locale: 'en', version_number: 1,
      fields: { headline: 'Secret launch' }, preview: { title: 'For the board', message: 'Comments by Friday' },
    });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-robots-tag']).toContain('noindex');
    // The same draft is still invisible to a read key
    expect((await app.inject({ method: 'GET', url: `/v2/pages/landing-page/launch/?auth_token=${fx.env.aDev.read}` })).statusCode).toBe(404);

    await visit('GET', link.path);
    const detail = (await call('aViewer', 'GET', `/v2/preview/${link.id}/`)).json().data;
    expect(detail).toMatchObject({ view_count: 2 });
    expect(detail.views).toHaveLength(2);
    expect(detail.views[0]).toEqual({ viewer_email: null, viewer_name: null, viewed_at: expect.any(String), feedback: null, feedback_comment: null });
    // Nothing about the reviewer's address is kept
    expect(JSON.stringify(await prisma.previewView.findMany())).not.toContain('198.51.100');
  });

  it('answers 404 for anything that is not a live link, and 410 once it has expired', async () => {
    const link = await make({ access_type: 'public', expires_in_days: 1 });
    const unknown = await visit('GET', `/preview/${'x'.repeat(43)}`);
    expect(unknown.statusCode).toBe(404);
    for (const path of ['/preview/short', `/preview/${'y'.repeat(99)}`, `/preview/${link.token.slice(0, -1)}`]) {
      const res = await visit('GET', path);
      expect([res.statusCode, res.json().message]).toEqual([404, unknown.json().message]);
    }
    await prisma.previewLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await visit('GET', link.path)).json()).toMatchObject({ status: 410, code: 'PREVIEW_EXPIRED' });
    expect((await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'approved' } })).statusCode).toBe(410);
    expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().meta.count).toBe(0);
    expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/?include_expired=true`)).json().data[0]).toMatchObject({ id: link.id, expired: true });

    // Deleted: gone at once
    const second = await make({ access_type: 'public' });
    expect((await call('aEditor', 'DELETE', `/v2/preview/${second.id}/`)).statusCode).toBe(204);
    expect((await visit('GET', second.path)).statusCode).toBe(404);
    // The item is trashed: the link shows nothing
    const third = await make({ access_type: 'public' });
    await prisma.page.update({ where: { id: pageId }, data: { deletedAt: new Date() } });
    expect((await visit('GET', third.path)).statusCode).toBe(404);
  });

  it('keeps a link password as a hash and opens only with it', async () => {
    const link = await make({ access_type: 'public', password: 'correct horse battery' });
    expect(link.password_protected).toBe(true);
    const stored = await prisma.previewLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(stored.password).not.toContain('correct horse');
    expect(stored.password).toMatch(/^\$2[aby]\$/);
    expect(JSON.stringify((await call('aOwner', 'GET', `/v2/preview/${link.id}/`)).json())).not.toContain(stored.password!);

    const none = await visit('GET', link.path);
    expect(none.json()).toMatchObject({ status: 401, code: 'PREVIEW_ACCESS_REQUIRED', details: { needs: 'password' } });
    expect(JSON.stringify(none.json())).not.toContain('Secret launch');
    expect((await visit('GET', link.path, { headers: { 'x-preview-password': 'wrong' } })).statusCode).toBe(401);
    expect((await visit('GET', link.path, { headers: { 'x-preview-password': 'correct horse battery' } })).json().data.fields).toEqual({ headline: 'Secret launch' });
    expect((await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'approved' } })).statusCode).toBe(401);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', password: 'short' })).statusCode).toBe(400);
  });

  describe('links limited to an email list', () => {
    const list = ['reviewer@partner.test', 'legal@partner.test'];
    // Spec 083: tries are counted against the reviewer who makes them, so each test is one reviewer at one
    // address (the tests above and below come from a new address every time)
    let reviewer = 0;
    beforeEach(() => void (reviewer += 1));
    // eslint-disable-next-line @typescript-eslint/no-shadow
    const visit = (method: 'GET' | 'POST', url: string, opts: { payload?: object; headers?: Record<string, string> } = {}) => anyone(method, url, { ...opts, from: `198.51.101.${reviewer}` });

    it('opens only for an address on the list that proved it with a code', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: ['Reviewer@Partner.test', 'legal@partner.test'] });
      expect(link.allowed_emails).toEqual(list);
      expect((await visit('GET', link.path)).json()).toMatchObject({ status: 401, details: { needs: 'email_verification' } });

      const asked = await visit('POST', `${link.path}/verify-email/`, { payload: { email: 'REVIEWER@partner.test' } });
      expect(asked.statusCode).toBe(202);
      expect(mail).toHaveLength(1);
      expect(mail[0]!.to).toBe('reviewer@partner.test');
      const code = codeFrom(mail[0]!);
      // Stored as a keyed hash, never the code
      const row = await prisma.previewVerificationCode.findFirstOrThrow();
      expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain(code);

      const verified = await visit('POST', `${link.path}/verify-code/`, { payload: { email: 'reviewer@partner.test', code } });
      expect(verified.statusCode).toBe(200);
      const pass = verified.json().data.pass as string;
      expect(verified.json().data).toMatchObject({ valid: true, expires_at: expect.any(String) });

      const opened = await visit('GET', link.path, { headers: { 'x-preview-pass': pass } });
      expect(opened.statusCode).toBe(200);
      expect(opened.json().data.fields).toEqual({ headline: 'Secret launch' });
      const fb = await visit('POST', `${link.path}/feedback/`, { headers: { 'x-preview-pass': pass }, payload: { feedback: 'changes_requested', comment: 'Date is wrong' } });
      expect(fb.statusCode).toBe(201);
      await visit('POST', `${link.path}/feedback/`, { headers: { 'x-preview-pass': pass }, payload: { feedback: 'approved' } });
      const views = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data.views;
      // One verdict per verified address: the latest
      expect(views.filter((v: any) => v.feedback)).toEqual([expect.objectContaining({ viewer_email: 'reviewer@partner.test', feedback: 'approved', feedback_comment: null })]);

      // The code worked once
      expect((await visit('POST', `${link.path}/verify-code/`, { payload: { email: 'reviewer@partner.test', code } })).statusCode).toBe(400);
    });

    it('does not open for someone who only claims a verified address, or holds a pass for something else', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: list });
      const other = await make({ access_type: 'email_allowlist', allowed_emails: list });
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      const pass = (await visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code: codeFrom(mail[0]!) } })).json().data.pass as string;

      const tries: Record<string, string>[] = [
        {},
        { 'x-preview-pass': 'reviewer@partner.test' },
        { 'x-viewer-email': 'reviewer@partner.test' },
        { 'x-preview-pass': pass.slice(0, -2) + 'AA' },
        { 'x-preview-pass': signViewerPass(link.id, 'reviewer@partner.test', new Date(Date.now() - 1000)) },
        { 'x-preview-pass': 'v1.' + link.id + '.' + Buffer.from('reviewer@partner.test').toString('base64url') + '.9999999999.' + 'A'.repeat(43) },
      ];
      for (const headers of tries) expect((await visit('GET', link.path, { headers })).statusCode).toBe(401);
      // A pass is for one link
      expect((await visit('GET', other.path, { headers: { 'x-preview-pass': pass } })).statusCode).toBe(401);
      expect((await visit('GET', `${link.path}?email=reviewer@partner.test`)).statusCode).toBe(401);

      // Taken off the list afterwards: the pass stops working
      await prisma.previewLink.update({ where: { id: link.id }, data: { allowedEmails: ['legal@partner.test'] } });
      expect((await visit('GET', link.path, { headers: { 'x-preview-pass': pass } })).statusCode).toBe(401);
    });

    it('gives five guesses per code, three codes per ten minutes, and the same answer to strangers', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: list });

      // Not on the list: same status and body as for an address that is, no mail. No such link: 404, as opening it
      // answers (spec 083)
      const stranger = await visit('POST', `${link.path}/verify-email/`, { payload: { email: 'mallory@elsewhere.test' } });
      const nowhere = await visit('POST', `/preview/${'z'.repeat(43)}/verify-email/`, { payload: { email: list[0] } });
      const listed = await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      expect([stranger.statusCode, nowhere.statusCode, listed.statusCode]).toEqual([202, 404, 202]);
      expect(stranger.json()).toEqual(listed.json());
      expect(mail.map((m) => m.to)).toEqual([list[0]]);

      const code = codeFrom(mail[0]!);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < CODE_ATTEMPTS; i++) {
        expect((await visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code: wrong } })).statusCode).toBe(400);
      }
      // Out of attempts: even the right code is refused
      const late = await visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code } });
      expect(late.json()).toMatchObject({ status: 400, message: 'That code is not valid. Ask for a new one.' });
      expect((await prisma.previewVerificationCode.findFirstOrThrow()).attempts).toBe(CODE_ATTEMPTS);

      // A new code replaces the old one; after three in the window no more are sent
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      expect(mail).toHaveLength(3);
      expect((await visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code: codeFrom(mail[1]!) } })).statusCode).toBe(400);
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      expect(mail).toHaveLength(3);
      expect((await visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code: codeFrom(mail[2]!) } })).statusCode).toBe(200);

      for (const payload of [{ email: 'not-an-email', code: '123456' }, { email: list[0], code: '12345' }, { email: list[0], code: '1234567' }, { email: list[0] }]) {
        expect((await visit('POST', `${link.path}/verify-code/`, { payload })).statusCode).toBe(400);
      }
    });

    it('guesses made together cannot share an attempt', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: list });
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      const real = codeFrom(mail[0]!);
      const guesses = Array.from({ length: 30 }, (_, i) => String(100000 + i)).filter((g) => g !== real);
      const results = await Promise.all(guesses.map((code) => visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code } })));
      // (400: wrong; 429: this reviewer's turns, or the address's allowance, are used up)
      expect(results.every((r) => r.statusCode === 400 || r.statusCode === 429)).toBe(true);
      expect(results.filter((r) => r.statusCode === 400).length).toBeLessThanOrEqual(10);
      expect((await prisma.previewVerificationCode.findFirstOrThrow()).attempts).toBe(CODE_ATTEMPTS);
    });

    it('never logs a code, an address or what the mail provider said, and answers without waiting for the mail', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: list });
      const logged: unknown[] = [];
      let release = () => {};
      setPreviewMailer((m) => {
        mail.push(m);
        return new Promise((_resolve, reject) => {
          release = () => reject(new Error(`provider rejected ${m.to} with code text ${m.text}`));
        });
      });
      const started = Date.now();
      // As the route does it: the work is left to go on after the answer
      previewService.afterAnswer(() => previewService.sendVerificationCode(link.token, list[0]!, { error: (...args) => void logged.push(args) }));
      expect(Date.now() - started).toBeLessThan(1000);
      // The mail is still "in flight": the answer did not wait for it
      await expect.poll(() => mail.length).toBe(1);
      expect(mail[0]!.subject).not.toMatch(/\d{6}/);
      release();
      await previewService.settled();
      expect(logged).toHaveLength(1);
      const text = JSON.stringify(logged);
      expect(text).toContain('Could not send a preview verification code');
      for (const secret of [codeFrom(mail[0]!), list[0]!, 'provider rejected']) expect(text).not.toContain(secret);
    });

    it('refuses the link type when no mail can be sent', async () => {
      setPreviewMailer(null);
      const res = await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'email_allowlist', allowed_emails: list });
      expect(res.json()).toMatchObject({ status: 400 });
      expect(res.json().message).toMatch(/no email configured/);
      expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'email_allowlist' })).statusCode).toBe(400);
    });

    it('stops an address that keeps guessing, however many codes it asks for', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: list });
      const guess = (code: string) => visit('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code } });
      // Three codes, five wrong guesses each: fifteen in a day
      for (let round = 0; round < 3; round++) {
        await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
        expect(mail).toHaveLength(round + 1);
        const real = codeFrom(mail[round]!);
        for (let i = 0; i < CODE_ATTEMPTS; i++) await guess(real === '000000' ? '111111' : '000000');
        // Spread the codes out, as an attacker waiting out the ten-minute window (and the quarter of an hour
        // that ten wrong codes in a row cost) would
        await prisma.previewVerificationCode.updateMany({ data: { createdAt: new Date(Date.now() - (3 - round) * 3600_000) } });
        await prisma.previewGuess.deleteMany();
      }
      // No more codes are sent, and nothing verifies for the rest of the day
      await visit('POST', `${link.path}/verify-email/`, { payload: { email: list[0] } });
      expect(mail).toHaveLength(3);
      await prisma.previewVerificationCode.create({ data: { previewLinkId: link.id, email: list[0]!, visitor: visitorHash(`198.51.101.${reviewer}`), codeHash: hashCode(link.id, list[0]!, '424242'), expiresAt: new Date(Date.now() + 60_000) } });
      expect((await guess('424242')).statusCode).toBe(400);
      // Another address on the list is not affected; nor is another reviewer who has a code for the same address
      await anyone('POST', `${link.path}/verify-email/`, { payload: { email: list[1] }, from: '198.51.102.1' });
      expect(mail.at(-1)!.to).toBe(list[1]);
      expect((await anyone('POST', `${link.path}/verify-code/`, { payload: { email: list[1], code: codeFrom(mail.at(-1)!) }, from: '198.51.102.1' })).statusCode).toBe(200);
      await anyone('POST', `${link.path}/verify-email/`, { payload: { email: list[0] }, from: '198.51.102.2' });
      expect(mail.at(-1)!.to).toBe(list[0]);
      expect((await anyone('POST', `${link.path}/verify-code/`, { payload: { email: list[0], code: codeFrom(mail.at(-1)!) }, from: '198.51.102.2' })).statusCode).toBe(200);
    });
  });

  it('locks a reviewer after ten wrong passwords in a row, and the link after a hundred from anywhere', async () => {
    const link = await make({ access_type: 'public', password: 'correct horse battery' });
    const one = '198.51.103.1';
    const guess = (password: string, from = one) => visit('GET', link.path, { from, headers: { 'x-preview-password': password } });
    for (let i = 0; i < 3; i++) expect((await guess(`guess-${i}`)).statusCode).toBe(401);
    // A right password in between clears the count
    expect((await guess('correct horse battery')).statusCode).toBe(200);
    for (let i = 0; i < PASSWORD_FAILURES; i++) expect((await guess(`guess-${i}`)).statusCode).toBe(401);

    // Spec 083: locked for the reviewer who guessed…
    const locked = await guess('correct horse battery');
    expect(locked.json()).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(locked.json().details.retryAfter).toBeGreaterThan(800);
    // …and for nobody else
    expect((await guess('correct horse battery', '198.51.103.2')).statusCode).toBe(200);
    expect((await visit('GET', link.path)).statusCode).toBe(401);

    // Wrong passwords from many addresses lock the link itself, for everyone, whatever they send
    await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: LINK_PASSWORD_FAILURES - 1 } });
    expect((await guess('one more wrong guess', '198.51.103.3')).statusCode).toBe(401);
    expect((await guess('correct horse battery', '198.51.103.4')).json()).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect((await visit('GET', link.path)).statusCode).toBe(429);
    expect((await visit('POST', `${link.path}/feedback/`, { headers: { 'x-preview-password': 'correct horse battery' }, payload: { feedback: 'approved' } })).statusCode).toBe(429);

    await prisma.previewLink.update({ where: { id: link.id }, data: { passwordLockedUntil: new Date(Date.now() - 1000) } });
    expect((await visit('GET', link.path, { headers: { 'x-preview-password': 'correct horse battery' } })).statusCode).toBe(200);
    // A link whose stored password is not a hash (the migration's marker) never opens
    await prisma.previewLink.update({ where: { id: link.id }, data: { password: '!' } });
    expect((await visit('GET', link.path, { headers: { 'x-preview-password': '!' } })).statusCode).toBe(401);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', password: 'x'.repeat(73) })).statusCode).toBe(400);
  }, 60_000);

  it('a request that carries a password is rate limited as a guess', async () => {
    const link = await make({ access_type: 'public', password: 'correct horse battery' });
    await prisma.previewLink.update({ where: { id: link.id }, data: { passwordLockedUntil: null } });
    const from = (headers?: Record<string, string>) => app.inject({ method: 'GET', url: link.path, remoteAddress: '203.0.113.77', ...(headers && { headers }) });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) {
      await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: 0, passwordLockedUntil: null } });
      // (and the reviewer's own count: this test is about the address's allowance)
      await prisma.previewGuess.deleteMany();
      codes.push((await from({ 'x-preview-password': `guess-${i}` })).statusCode);
    }
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
    // Looking without guessing is counted separately
    expect((await from()).statusCode).toBe(401);
  }, 60_000);

  it('never puts a link token in the audit log, whatever the answer', async () => {
    setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
    const gated = await make({ access_type: 'public', password: 'correct horse battery' });
    const listed = await make({ access_type: 'email_allowlist', allowed_emails: ['reviewer@partner.test'] });
    const members = await make({ access_type: 'login_required' });
    const open = await make({ access_type: 'public' });
    await prisma.auditEvent.deleteMany();
    await getAuditWriter().flush();
    await prisma.auditEvent.deleteMany();

    await visit('GET', gated.path); // 401 password
    await visit('GET', listed.path); // 401 email verification
    await visit('GET', members.path); // 401 login
    await visit('GET', open.path); // 200
    await visit('GET', `/preview/${'q'.repeat(43)}`); // 404
    await visit('POST', `${listed.path}/verify-email/`, { payload: { email: 'reviewer@partner.test' } });
    await visit('POST', `${listed.path}/verify-code/`, { payload: { email: 'reviewer@partner.test', code: '000000' } });
    await visit('POST', `${open.path}/feedback/`, { payload: { feedback: 'approved' } });
    await getAuditWriter().flush();

    const rows = await prisma.auditEvent.findMany();
    expect(rows.length).toBeGreaterThanOrEqual(6);
    const text = JSON.stringify(rows);
    for (const link of [gated, listed, members, open]) expect(text).not.toContain(link.token);
    expect(text).not.toContain('q'.repeat(43));
    expect(rows.filter((r) => r.action === 'access.denied').map((r) => r.path)).toEqual(['/preview/:token', '/preview/:token', '/preview/:token']);
    // What reviewers did is in the link's own environment
    expect(rows.filter((r) => r.action.startsWith('preview.')).every((r) => r.organizationId === fx.env.aDev.id)).toBe(true);
  });

  it('keeps counting views of a busy link without keeping a row for each', async () => {
    const link = await make({ access_type: 'public' });
    await prisma.previewLink.update({ where: { id: link.id }, data: { viewCount: MAX_VIEW_ROWS } });
    expect((await visit('GET', link.path)).statusCode).toBe(200);
    expect(await prisma.previewView.count({ where: { previewLinkId: link.id } })).toBe(0);
    expect((await prisma.previewLink.findUniqueOrThrow({ where: { id: link.id } })).viewCount).toBe(MAX_VIEW_ROWS + 1);
  });

  it('opens a login-required link only for a signed-in member, through the Admin UI', async () => {
    const link = await make({ access_type: 'login_required' });
    expect((await visit('GET', link.path)).json()).toMatchObject({ status: 401, details: { needs: 'login' } });
    // A key is not a login on the public route
    expect((await app.inject({ method: 'GET', url: link.path, headers: fx.as('aOwner', 'aDev')! })).statusCode).toBe(401);

    // Spec 083: with its address, as the Admin UI's preview page does for a member (reading by id is for Editors)
    expect((await call('aViewer', 'GET', `/v2/preview/${link.id}/content/`)).statusCode).toBe(403);
    const res = await call('aViewer', 'POST', '/v2/preview/open/', { token: link.token });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.fields).toEqual({ headline: 'Secret launch' });
    const view = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data.views[0];
    expect(view).toMatchObject({ viewer_email: 'viewer@a.test', viewer: { type: 'admin_user', id: 'usr_a_viewer' } });
  });

  it('shows a chosen version and language', async () => {
    await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', fields: { headline: 'Second draft' } });
    expect((await visit('GET', (await make({ access_type: 'public' })).path)).json().data).toMatchObject({ version_number: 2, fields: { headline: 'Second draft' } });
    expect((await visit('GET', (await make({ access_type: 'public', version_number: 1 })).path)).json().data).toMatchObject({ version_number: 1, fields: { headline: 'Secret launch' } });
    // Spec 083: a version or a language the item does not have is refused when the link is made, not when it is opened
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', version_number: 9 })).statusCode).toBe(400);
    expect((await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', locale: 'fr' })).statusCode).toBe(400);
    // A version that is gone since (history is trimmed) is a 404 when opened
    const pinned = await make({ access_type: 'public', version_number: 1 });
    await prisma.previewLink.update({ where: { id: pinned.id }, data: { versionNumber: 9 } });
    expect((await visit('GET', pinned.path)).statusCode).toBe(404);
  });

  it('validates what a link can be, and caps how many an item has', async () => {
    const bad = async (body: object) => (await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, body)).statusCode;
    expect(await bad({})).toBe(400);
    expect(await bad({ access_type: 'secret' })).toBe(400);
    expect(await bad({ access_type: 'public', expires_in_days: 0 })).toBe(400);
    expect(await bad({ access_type: 'public', expires_in_days: 91 })).toBe(400);
    expect(await bad({ access_type: 'public', title: 'x'.repeat(201) })).toBe(400);
    expect(await bad({ access_type: 'email_allowlist', allowed_emails: ['nope'] })).toBe(400);
    expect(await bad({ access_type: 'public', token: 'chosen-by-me' })).toBe(400);
    expect((await call('aEditor', 'POST', `/v2/content/media/${pageId}/preview/`, { access_type: 'public' })).statusCode).toBe(400);

    await prisma.previewLink.createMany({
      data: Array.from({ length: 50 }, (_, i) => ({ organizationId: fx.env.aDev.id, contentType: 'PAGE' as const, contentId: pageId, accessType: 'PUBLIC' as const, token: `seed-token-${i}-${'t'.repeat(30)}`, expiresAt: new Date(Date.now() + 3600_000), createdBy: { type: 'system', id: 'seed' } })),
    });
    expect(await bad({ access_type: 'public' })).toBe(400);

    // A link holds a bounded amount of anonymous feedback
    const first = await prisma.previewLink.findFirstOrThrow();
    expect((await visit('POST', `/preview/${first.token}/feedback/`, { payload: { feedback: 'great' } })).statusCode).toBe(400);
    expect((await visit('POST', `/preview/${first.token}/feedback/`, { payload: { feedback: 'approved', comment: 'Ship it' } })).statusCode).toBe(201);
    await prisma.previewView.createMany({ data: Array.from({ length: 499 }, () => ({ previewLinkId: first.id, feedback: 'NEUTRAL' as const })) });
    expect((await visit('POST', `/preview/${first.token}/feedback/`, { payload: { feedback: 'approved' } })).statusCode).toBe(400);
  });

  it('limits how often one address may guess', async () => {
    const link = await make({ access_type: 'email_allowlist', allowed_emails: ['reviewer@partner.test'] });
    const from = (n: number) => app.inject({ method: 'POST', url: `${link.path}/verify-code/`, remoteAddress: '203.0.113.9', payload: { email: 'reviewer@partner.test', code: String(100000 + n) } });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) {
      // (the reviewer's own count is cleared: this test is about the address's allowance)
      await prisma.previewGuess.deleteMany();
      codes.push((await from(i)).statusCode);
    }
    expect(codes.slice(0, 20).every((c) => c === 400)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
    const limited = await from(99);
    expect(limited.json()).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
  });
});
