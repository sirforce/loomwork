/** Spec 080, step 1: endings with rich content and a button, through HTTP against a real database. */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { runnerIo } from '../../src/modules/forms/runner.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { createOrganization } from './fixtures.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const BODY = '<p>We will reply to <strong>{email}</strong> within two working days.</p><ul><li>Hello {name}</li></ul><p><a href="https://example.com/next">Next</a></p>';
const ending = (over: Record<string, unknown> = {}) => ({
  id: 'end-general',
  title: 'Thanks, {name}',
  message: 'We will reply within two working days.',
  body: BODY,
  button: { label: 'See our work, {name}', url: '/work?from={name}' },
  ...over,
});
const definition = (endings: unknown[] = [ending()]) => ({
  version: 1,
  layout: 'single',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
  ],
  endings,
});

const ALLOWED = /<(?!\/?(?:p|br|strong|b|em|i|u|a|ul|ol|li|h3|h4|blockquote)(?:>| href="[^"<>]*"(?: rel="noopener noreferrer")?>))/;

describe('Form endings with content (database)', () => {
  let app: FastifyInstance;
  let read: string;
  let write: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    add.mockClear();
    resetVisitorLimits();
    resetAutoreplyLimits();
    const orgId = (await createOrganization('fe')).id;
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'e1' }), { status: 200 }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const auth = () => ({ authorization: `Bearer ${write}` });
  const admin = {
    get: (path: string) => request(app.server).get(`/v2/admin/forms${path}`).set(auth()),
    post: (path: string, body: object = {}) => request(app.server).post(`/v2/admin/forms${path}`).set(auth()).send(body),
    patch: (path: string, body: object) => request(app.server).patch(`/v2/admin/forms${path}`).set(auth()).send(body),
  };
  const pub = {
    get: (key: string) => request(app.server).get(`/v2/forms/${key}/?auth_token=${read}`),
    submit: (key: string, body: object) => request(app.server).post(`/v2/forms/${key}/submissions/?auth_token=${read}`).send(body),
  };
  const started = (formId: string) => signStartedToken(formId, Date.now() - 60_000, 'test-secret');

  async function publishedForm(def: object = definition(), settings: object = {}) {
    const created = await admin.post('/', { key: 'contact-us', name: 'Contact us', definition: def, settings });
    expect(created.status).toBe(201);
    const form = created.body.data as { id: string };
    expect((await admin.post(`/${form.id}/publish/`)).status).toBe(200);
    return form;
  }

  it('answers body_html and button with the ending, and carries body and button in the public definition', async () => {
    const form = await publishedForm();

    const shown = await pub.get('contact-us');
    expect(shown.status).toBe(200);
    expect(shown.body.data.definition.endings).toEqual([ending()]);

    const res = await pub.submit('contact-us', { answers: { name: 'Ada', email: 'ada@example.com' }, started_token: started(form.id) });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({
      data: {
        received: true,
        ending: {
          id: 'end-general',
          title: 'Thanks, Ada',
          message: 'We will reply within two working days.',
          redirect_url: null,
          body_html:
            '<p>We will reply to <strong>ada@example.com</strong> within two working days.</p><ul><li>Hello Ada</li></ul><p><a href="https://example.com/next" rel="noopener noreferrer">Next</a></p>',
          button: { label: 'See our work, Ada', url: '/work?from=Ada' },
          page: null,
        },
      },
    });
  });

  it('answers null for both when an ending has neither', async () => {
    const form = await publishedForm(definition([{ id: 'plain', title: 'Thanks', message: 'Bye' }]));
    const res = await pub.submit('contact-us', { answers: { name: 'Ada', email: 'ada@example.com' }, started_token: started(form.id) });
    expect(res.body.data.ending).toEqual({ id: 'plain', title: 'Thanks', message: 'Bye', redirect_url: null, body_html: null, button: null, page: null });
  });

  it("escapes a respondent's markup in body_html and encodes it in the button's address", async () => {
    const form = await publishedForm();
    const name = '<script>alert(1)</script><img src=x onerror=alert(1)>"\'</p>';
    const res = await pub.submit('contact-us', { answers: { name, email: 'ada@example.com' }, started_token: started(form.id) });
    expect(res.status).toBe(202);
    const e = res.body.data.ending;
    expect(e.body_html).toContain('<li>Hello &lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&lt;/p&gt;</li>');
    expect(e.body_html).not.toMatch(ALLOWED);
    expect(e.body_html).not.toMatch(/<script|<img/);
    expect(e.button.url).toBe('/work?from=%3Cscript%3Ealert%281%29%3C%2Fscript%3E%3Cimg%20src%3Dx%20onerror%3Dalert%281%29%3E%22%27%3C%2Fp%3E');
    expect(e.button.url).not.toMatch(/[<>"'\s]/);
    // Plain text stays plain text: the site escapes it where it shows it
    expect(e.title).toBe(`Thanks, ${name}`);
    expect(e.button.label).toBe(`See our work, ${name}`);
  });

  it('answers the same ending, with the new properties, on the honeypot, duplicate-email and bad-token paths', async () => {
    const form = await publishedForm(definition(), { limits: { one_per_email: true } });
    const empty = {
      id: 'end-general',
      title: 'Thanks, ',
      message: 'We will reply within two working days.',
      redirect_url: null,
      body_html: '<p>We will reply to <strong></strong> within two working days.</p><ul><li>Hello </li></ul><p><a href="https://example.com/next" rel="noopener noreferrer">Next</a></p>',
      button: { label: 'See our work,', url: '/work?from=' },
      page: null,
    };
    const filled = { ...empty, title: 'Thanks, Ada', body_html: empty.body_html.replace('<strong></strong>', '<strong>ada@example.com</strong>').replace('Hello ', 'Hello Ada'), button: { label: 'See our work, Ada', url: '/work?from=Ada' } };
    const answers = { name: 'Ada', email: 'ada@example.com' };

    // Honeypot: nothing stored, variables empty
    const bot = await pub.submit('contact-us', { answers, website: 'https://spam.example', started_token: started(form.id) });
    expect(bot.status).toBe(202);
    expect(bot.body.data).toEqual({ received: true, ending: empty });
    expect(await prisma.formSubmission.count({ where: { formId: form.id } })).toBe(0);

    // A forged token: stored as spam, the normal ending
    const forged = await pub.submit('contact-us', { answers: { ...answers, email: 'bo@example.com' }, started_token: 'forged' });
    expect(forged.status).toBe(202);
    expect(forged.body.data.ending).toEqual({ ...filled, body_html: filled.body_html.replace('ada@example.com', 'bo@example.com') });
    expect(await prisma.formSubmission.count({ where: { formId: form.id, spam: true } })).toBe(1);

    // Normal, then the same email again
    const first = await pub.submit('contact-us', { answers, started_token: started(form.id) });
    expect(first.body.data.ending).toEqual(filled);
    const again = await pub.submit('contact-us', { answers, started_token: started(form.id) });
    expect(again.status).toBe(202);
    expect(again.body.data.ending).toEqual(filled);
    expect(await prisma.formSubmission.count({ where: { formId: form.id, spam: false } })).toBe(1);
  });

  it('with a redirect, still answers the content (the site leaves and shows neither)', async () => {
    const form = await publishedForm(definition([ending({ redirect_url: 'https://site.example/thanks?n={name}' })]));
    const res = await pub.submit('contact-us', { answers: { name: 'Bo & Co', email: 'bo@example.com' }, started_token: started(form.id) });
    expect(res.body.data.ending).toMatchObject({ redirect_url: 'https://site.example/thanks?n=Bo%20%26%20Co', button: { label: 'See our work, Bo & Co', url: '/work?from=Bo%20%26%20Co' } });
    expect(res.body.data.ending.body_html).toContain('Hello Bo &amp; Co');
  });

  describe('saving', () => {
    const hostile: Array<[string, string, RegExp]> = [
      ['a script tag', '<p>a</p><script>alert(1)</script>', /ending end-general: body: <script> is not allowed/],
      ['a script tag in mixed case', '<ScRiPt src="//evil.example/x.js"></sCrIpT>', /<script> is not allowed/],
      ['an event handler', '<p onclick="alert(1)">a</p>', /ending end-general: body: attribute "onclick" on <p> is not allowed/],
      ['an event handler on a link', '<a href="/a" onmouseover=alert(1)>a</a>', /attribute "onmouseover" on <a> is not allowed/],
      ['an image with a handler', '<img src=x onerror=alert(1)>', /<img> is not allowed/],
      ['a frame', '<iframe src="https://evil.example"></iframe>', /<iframe> is not allowed/],
      ['a style attribute', '<p style="position:fixed">a</p>', /attribute "style" on <p> is not allowed/],
      ['a javascript: address', '<a href="javascript:alert(1)">a</a>', /a link must go to an http\(s\), mailto or tel address/],
      ['a javascript: address in mixed case', '<a href="JaVaScRiPt:alert(1)">a</a>', /a link must go to/],
      ['a javascript: address after a space', '<a href=" javascript:alert(1)">a</a>', /a link must go to/],
      ['a javascript: address with a tab inside', '<a href="java\tscript:alert(1)">a</a>', /a link must go to/],
      ['a javascript: address with an entity inside', '<a href="java&#x09;script:alert(1)">a</a>', /a link must go to/],
      ['a javascript: address written with entities', '<a href="&#106;avascript&colon;alert(1)">a</a>', /a link must go to/],
      ['a data: address', '<a href="data:text/html;base64,PHNjcmlwdD4=">a</a>', /a link must go to/],
      ['a vbscript: address', '<a href="VBScript:msgbox(1)">a</a>', /a link must go to/],
      ['an address on another host without a scheme', '<a href="//evil.example">a</a>', /a link must go to/],
      ['a backslash address', '<a href="/\\evil.example">a</a>', /a link must go to/],
      ['a variable in an address', '<a href="https://example.com/{name}">a</a>', /a link's address cannot hold a variable/],
      ['a comment', '<p>a</p><!-- <script>alert(1)</script> -->', /comments are not allowed/],
      ['a CDATA section', '<![CDATA[<script>alert(1)</script>]]>', /CDATA sections are not allowed/],
      ['an unclosed tag', '<p><strong>a</p>', /tags must be closed in the order they were opened|is not closed/],
      ['a tag without its end', '<p>a<a href="/x"', /a tag is not finished/],
      ['a tag inside a tag', '<scr<script>ipt>alert(1)</scr</script>ipt>', /is not allowed/],
      ['entities that decode into a tag', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>', /text that would become a tag when decoded/],
      ['10,001 characters', 'a'.repeat(10001), /content must be at most 10,000 characters/],
      ['100 KB of "<"', '<'.repeat(100_000), /content must be at most 10,000 characters/],
      ['10,000 "<"', '<'.repeat(10_000), /a "<" that is not part of a tag must be written &lt;/],
    ];

    it('refuses content outside the allowlist with 422, naming the ending and the tag or attribute, on create, update and import', async () => {
      const good = await admin.post('/', { key: 'contact-us', name: 'Contact us', definition: definition() });
      expect(good.status).toBe(201);
      expect(good.body.data.validation).toEqual({ ok: true, errors: [], warnings: [] });
      const id = good.body.data.id as string;

      for (const [what, body, message] of hostile) {
        const startedAt = Date.now();
        const res = await admin.patch(`/${id}/`, { definition: definition([ending({ body })]) });
        expect(res.status, what).toBe(422);
        expect(res.body.code, what).toBe('VALIDATION_ERROR');
        expect(res.body.details.errors.definition.join('\n'), what).toMatch(message);
        // Names only: nothing of the content comes back
        expect(JSON.stringify(res.body), what).not.toMatch(/alert\(1\)|evil\.example/);
        expect(Date.now() - startedAt, what).toBeLessThan(2000);

        const created = await admin.post('/', { key: 'other', name: 'Other', definition: definition([ending({ body })]) });
        expect(created.status, what).toBe(422);
      }
      // Nothing of it was stored
      const kept = await admin.get(`/${id}/`);
      expect(kept.body.data.definition.endings).toEqual([ending()]);
      expect(await prisma.form.count({ where: { key: 'other' } })).toBe(0);

      const imported = await admin.post('/import/', { format: 'loomwork-form', version: 1, form: { key: 'imported', name: 'Imported', definition: definition([ending({ body: '<script>alert(1)</script>' })]), settings: {} } });
      expect(imported.status).toBe(422);
      expect(await prisma.form.count({ where: { key: 'imported' } })).toBe(0);
    });

    it('reports a button that is not usable with the other problems of the draft, and refuses to publish it', async () => {
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ label: 'Go', url: 'javascript:alert(1)' }, 'ending end-general: button url must be an http(s) URL or a path that starts with one /'],
        [{ label: 'Go', url: 'JAVASCRIPT:alert(1)' }, 'ending end-general: button url must be an http(s) URL or a path that starts with one /'],
        [{ label: 'Go', url: 'data:text/html,x' }, 'ending end-general: button url must be an http(s) URL or a path that starts with one /'],
        [{ label: 'Go', url: '//evil.example' }, 'ending end-general: button url must be an http(s) URL or a path that starts with one /'],
        [{ label: 'Go', url: '{name}' }, 'ending end-general: button url must be an http(s) URL or a path that starts with one /'],
        [{ label: 'Go', url: 'https://{hidden.x}.example/' }, 'ending end-general: button url can only have a variable in its path or query, not in its scheme or host'],
        [{ label: 'Go', url: 'https://ok.example{name}/' }, 'ending end-general: button url can only have a variable in its path or query, not in its scheme or host'],
        [{ label: 'Go', url: 'https://ok.example:{name}/' }, 'ending end-general: button url can only have a variable in its path or query, not in its scheme or host'],
        [{ label: 'Go', url: 'https://{name}@ok.example/' }, 'ending end-general: button url can only have a variable in its path or query, not in its scheme or host'],
        [{ label: '', url: '/a' }, 'ending end-general: button label must be 1 to 60 characters'],
        [{ label: 'x'.repeat(61), url: '/a' }, 'ending end-general: button label must be 1 to 60 characters'],
        [{ label: 'Go', url: `/${'a'.repeat(2000)}` }, 'ending end-general: button url must be at most 2,000 characters'],
      ];
      const created = await admin.post('/', { key: 'contact-us', name: 'Contact us', definition: definition() });
      const id = created.body.data.id as string;
      for (const [button, message] of cases) {
        const saved = await admin.patch(`/${id}/`, { definition: definition([ending({ button })]) });
        expect(saved.status, message).toBe(200);
        expect(saved.body.data.validation, message).toEqual({ ok: false, errors: [message], warnings: [] });
        const published = await admin.post(`/${id}/publish/`);
        expect(published.status, message).toBe(422);
        expect(published.body.details.errors.definition, message).toEqual([message]);
      }
      expect((await pub.get('contact-us')).status).toBe(404);
    });

    it('accepts every tag of the allowlist', async () => {
      const body =
        '<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br>g</p><h3>h</h3><h4>i</h4><ul><li>j</li></ul><ol><li>k</li></ol><blockquote><p>l</p></blockquote>' +
        '<p><a href="https://example.com/">m</a> <a href="mailto:hello@example.com">n</a> <a href="tel:+15551234567">o</a> <a href="/work">p</a></p>';
      const form = await publishedForm(definition([ending({ body })]));
      const res = await pub.submit('contact-us', { answers: { name: 'Ada', email: 'ada@example.com' }, started_token: started(form.id) });
      expect(res.body.data.ending.body_html).toBe(body.replace('<a href="https://example.com/">', '<a href="https://example.com/" rel="noopener noreferrer">'));
    });
  });

  it('applies the allowlist again to a published version that was stored without the check', async () => {
    const form = await publishedForm();
    const stored = definition([ending({ body: '<p onclick="alert(1)">Hi {name}</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><a href="{name}">y</a>', button: { label: 'Go', url: 'javascript:alert(1)' } })]);
    await prisma.formVersion.updateMany({ where: { formId: form.id }, data: { definition: stored } });
    const res = await pub.submit('contact-us', { answers: { name: 'javascript:alert(1)', email: 'ada@example.com' }, started_token: started(form.id) });
    expect(res.status).toBe(202);
    expect(res.body.data.ending.body_html).toBe('<p>Hi javascript:alert(1)</p>xy');
    expect(res.body.data.ending.button).toBeNull();
  });
});
