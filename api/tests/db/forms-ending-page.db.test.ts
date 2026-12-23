/** Spec 080, step 2: an ending that goes to a page of the site, through HTTP against a real database. */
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
import { resolveEndingPage } from '../../src/modules/forms/ending-page.js';
import { recordMove } from '../../src/modules/seo/redirects.service.js';
import { createOrganization } from './fixtures.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const REF = '/v2/pages/landing-page/thank-you/';
const ending = (over: Record<string, unknown> = {}) => ({ id: 'end-general', title: 'Thanks, {name}', message: 'Plain.', body: '<p>Hello {name}</p>', button: { label: 'Go', url: '/work' }, page: REF, ...over });
const definition = (endings: unknown[] = [ending()]) => ({
  version: 1,
  layout: 'single',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
  ],
  endings,
});
const WARNING = 'ending end-general: the page it goes to was not found or is not published, so the ending is shown in place';

describe('An ending on a page (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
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
    orgId = (await createOrganization('fp')).id;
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
  const answers = { name: 'Ada', email: 'ada@example.com' };

  async function pageType(organizationId = orgId, slug = 'landing-page', seo: object | null = null) {
    return prisma.pageType.create({ data: { organizationId, slug, name: slug, schema: { fields: [], ...(seo && { seo }) } } });
  }
  async function page(typeId: string | null, slug: string, over: { organizationId?: string; status?: 'DRAFT' | 'PUBLISHED'; locale?: string; title?: string; isDraft?: boolean; restricted?: boolean; deleted?: boolean; fields?: object } = {}) {
    const status = over.status ?? 'PUBLISHED';
    return prisma.page.create({
      data: {
        organizationId: over.organizationId ?? orgId,
        slug,
        pageTypeId: typeId,
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        ...(over.restricted && { accessMode: 'RESTRICTED' as const, accessTags: ['members'] }),
        ...(over.deleted && { deletedAt: new Date() }),
        versions: { create: [{ locale: over.locale ?? 'en', versionNumber: 1, status: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT', isDraft: over.isDraft ?? status !== 'PUBLISHED', title: over.title ?? 'Thank you', fields: over.fields ?? {} }] },
      },
    });
  }
  async function publishedForm(def: object = definition(), settings: object = {}) {
    const created = await admin.post('/', { key: 'contact-us', name: 'Contact us', definition: def, settings });
    expect(created.status).toBe(201);
    const form = created.body.data as { id: string };
    expect((await admin.post(`/${form.id}/publish/`)).status).toBe(200);
    return form;
  }
  const submit = async (formId: string, body: object = {}) => {
    const res = await pub.submit('contact-us', { answers, started_token: started(formId), ...body });
    expect(res.status).toBe(202);
    return res.body.data.ending as Record<string, unknown>;
  };

  it('answers the page with its address and title, and carries page in the public definition', async () => {
    const type = await pageType();
    await page(type.id, 'thank-you');
    const form = await publishedForm();

    expect((await pub.get('contact-us')).body.data.definition.endings).toEqual([ending()]);
    expect(await submit(form.id)).toEqual({
      id: 'end-general',
      title: 'Thanks, Ada',
      message: 'Plain.',
      redirect_url: null,
      body_html: '<p>Hello Ada</p>',
      button: { label: 'Go', url: '/work' },
      page: { path: '/thank-you', title: 'Thank you' },
    });
    const saved = await admin.get(`/${form.id}/`);
    expect(saved.body.data.validation).toEqual({ ok: true, errors: [], warnings: [] });
  });

  it('answers page null for an ending that names none', async () => {
    const form = await publishedForm(definition([{ id: 'plain', title: 'Thanks' }]));
    expect(await submit(form.id)).toEqual({ id: 'plain', title: 'Thanks', message: null, redirect_url: null, body_html: null, button: null, page: null });
  });

  it('uses the page type\'s URL pattern and a single page\'s own', async () => {
    const type = await pageType(orgId, 'landing-page', { url_pattern: '/info/{slug}' });
    await page(type.id, 'thank-you');
    await page(null, 'thanks', { title: 'Thanks a lot', fields: { title: 'From the fields' } });
    const form = await publishedForm(definition([ending()]));
    expect((await submit(form.id)).page).toEqual({ path: '/info/thank-you', title: 'Thank you' });
    expect(await resolveEndingPage(orgId, '/v2/pages/*/thanks/')).toEqual({ path: '/thanks', title: 'From the fields' });
    // A single page is not a page of a type, and the other way round
    expect(await resolveEndingPage(orgId, '/v2/pages/landing-page/thanks/')).toBeNull();
    expect(await resolveEndingPage(orgId, '/v2/pages/*/thank-you/')).toBeNull();
  });

  it('answers the same page on the honeypot, forged-token and duplicate-email paths', async () => {
    const type = await pageType();
    await page(type.id, 'thank-you');
    const form = await publishedForm(definition(), { limits: { one_per_email: true } });
    const target = { path: '/thank-you', title: 'Thank you' };

    const bot = await pub.submit('contact-us', { answers, website: 'https://spam.example', started_token: started(form.id) });
    expect(bot.status).toBe(202);
    expect(bot.body.data.ending.page).toEqual(target);
    expect(await prisma.formSubmission.count({ where: { formId: form.id } })).toBe(0);

    const forged = await pub.submit('contact-us', { answers: { ...answers, email: 'bo@example.com' }, started_token: 'forged' });
    expect(forged.body.data.ending.page).toEqual(target);

    expect((await submit(form.id)).page).toEqual(target);
    expect((await submit(form.id)).page).toEqual(target);
    expect(await prisma.formSubmission.count({ where: { formId: form.id, spam: false } })).toBe(1);
  });

  it('answers null, and warns without stopping a save or a publish, when the page is not there to be shown', async () => {
    const type = await pageType();
    // Nothing yet: saved and published all the same
    const form = await publishedForm();
    const check = async (what: string) => {
      resetVisitorLimits();
      expect((await submit(form.id, { answers: { name: 'Ada', email: `${what.replace(/\W/g, '')}@example.com` } })).page, what).toBeNull();
      const saved = await admin.patch(`/${form.id}/`, { definition: definition() });
      expect(saved.status, what).toBe(200);
      expect(saved.body.data.validation, what).toEqual({ ok: true, errors: [], warnings: [WARNING] });
      const published = await admin.post(`/${form.id}/publish/`);
      expect(published.status, what).toBe(200);
      expect(published.body.data.validation.warnings, what).toEqual([WARNING]);
    };
    await check('missing');

    const draft = await page(type.id, 'thank-you', { status: 'DRAFT' });
    await check('a draft');

    // Published once, then taken down
    await prisma.page.update({ where: { id: draft.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await check('published, with no published version');
    await prisma.pageVersion.updateMany({ where: { pageId: draft.id }, data: { isDraft: false, status: 'PUBLISHED' } });
    expect((await submit(form.id, { answers: { name: 'Ada', email: 'now@example.com' } })).page).toEqual({ path: '/thank-you', title: 'Thank you' });

    await prisma.page.update({ where: { id: draft.id }, data: { deletedAt: new Date() } });
    await check('trashed');
    await prisma.page.update({ where: { id: draft.id }, data: { deletedAt: null } });

    // Published in another language only: the site's default language is the one answered
    await prisma.pageVersion.updateMany({ where: { pageId: draft.id }, data: { locale: 'fr' } });
    await check('another language');
  });

  it('never answers a page of another environment or organization, and does not tell that it exists', async () => {
    const other = (await createOrganization('fp-other')).id;
    const otherType = await pageType(other);
    await page(otherType.id, 'thank-you', { organizationId: other, title: 'Secret plans' });
    const form = await publishedForm();
    const ended = await submit(form.id);
    expect(ended.page).toBeNull();
    expect(JSON.stringify(ended)).not.toContain('Secret plans');
    // The same answer, and the same warning, as for a page that is nowhere
    const saved = await admin.get(`/${form.id}/`);
    expect(saved.body.data.validation.warnings).toEqual([WARNING]);
    expect(JSON.stringify(saved.body)).not.toContain('Secret plans');
    // Even with the type here and the page only there
    await pageType();
    expect((await submit(form.id, { answers: { name: 'Ada', email: 'two@example.com' } })).page).toBeNull();
    expect(await resolveEndingPage(other, REF)).toEqual({ path: '/thank-you', title: 'Secret plans' });
  });

  it('answers a members-only page without its title', async () => {
    const type = await pageType();
    await page(type.id, 'thank-you', { restricted: true, title: 'Members: the secret menu', fields: { title: 'Members: the secret menu' } });
    const form = await publishedForm();
    const ended = await submit(form.id);
    expect(ended.page).toEqual({ path: '/thank-you', title: '' });
    expect(JSON.stringify(ended)).not.toContain('secret menu');
    expect((await admin.get(`/${form.id}/`)).body.data.validation.warnings).toEqual([]);
  });

  it('follows a renamed slug through the site\'s redirects, and answers null without one', async () => {
    const type = await pageType(orgId, 'landing-page', { url_pattern: '/info/{slug}' });
    await page(type.id, 'thanks-a-lot', { title: 'Thanks a lot' });
    const form = await publishedForm();
    // Renamed with no redirect: the form still points at the old slug
    expect((await submit(form.id)).page).toBeNull();

    await recordMove(orgId, '/info/thank-you', '/info/thanks-a-lot');
    expect((await submit(form.id, { answers: { name: 'Ada', email: 'b@example.com' } })).page).toEqual({ path: '/info/thanks-a-lot', title: 'Thanks a lot' });
    expect((await admin.get(`/${form.id}/`)).body.data.validation.warnings).toEqual([]);
    // Following it is not a visit: no hit is counted
    expect((await prisma.redirect.findFirstOrThrow({ where: { organizationId: orgId } })).hits).toBe(0);

    // Renamed twice
    await prisma.page.updateMany({ where: { organizationId: orgId, slug: 'thanks-a-lot' }, data: { slug: 'merci' } });
    await prisma.redirect.deleteMany({ where: { organizationId: orgId } });
    await prisma.redirect.createMany({ data: [
      { organizationId: orgId, from: '/info/thank-you', to: '/info/thanks-a-lot', status: 301 },
      { organizationId: orgId, from: '/info/thanks-a-lot', to: '/info/merci', status: 301 },
    ] });
    expect(await resolveEndingPage(orgId, REF)).toEqual({ path: '/info/merci', title: 'Thanks a lot' });
  });

  it('does not follow a redirect that leads somewhere else than a published page', async () => {
    await pageType();
    const cases: Array<[string, number]> = [
      ['https://evil.example/thanks', 301],
      ['//evil.example/thanks', 301],
      ['/\\evil.example', 301],
      ['/nowhere', 301],
      ['/thank-you', 301],
      ['/gone', 410],
    ];
    for (const [to, status] of cases) {
      await prisma.redirect.deleteMany({ where: { organizationId: orgId } });
      await prisma.redirect.create({ data: { organizationId: orgId, from: '/thank-you', to, status } });
      expect(await resolveEndingPage(orgId, REF), to).toBeNull();
    }
    // A loop ends
    await prisma.redirect.deleteMany({ where: { organizationId: orgId } });
    await prisma.redirect.createMany({ data: [
      { organizationId: orgId, from: '/thank-you', to: '/b', status: 301 },
      { organizationId: orgId, from: '/b', to: '/thank-you', status: 301 },
    ] });
    expect(await resolveEndingPage(orgId, REF)).toBeNull();
    // A redirect to a draft, a trashed page or a page of another type is not followed either
    await prisma.redirect.deleteMany({ where: { organizationId: orgId } });
    await prisma.redirect.create({ data: { organizationId: orgId, from: '/thank-you', to: '/draft-page', status: 301 } });
    const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: orgId } });
    await page(type.id, 'draft-page', { status: 'DRAFT' });
    expect(await resolveEndingPage(orgId, REF)).toBeNull();
  });

  it('only ever answers a path that starts with one slash, whatever the URL pattern is', async () => {
    const patterns: Array<[string, string | null]> = [
      ['https://evil.example/{slug}', '/https:/evil.example/thank-you'],
      ['//evil.example/{slug}', '/evil.example/thank-you'],
      ['{slug}', '/thank-you'],
      ['/a//b/{slug}', '/a/b/thank-you'],
      ['/\\evil.example/{slug}', null],
      ['/a b/{slug}', null],
      ['/{title}', null],
      [`/${'a'.repeat(2100)}/{slug}`, null],
    ];
    const type = await pageType();
    await page(type.id, 'thank-you', { title: 'x', fields: { title: '\\\\evil.example\n' } });
    for (const [pattern, path] of patterns) {
      await prisma.pageType.update({ where: { id: type.id }, data: { schema: { fields: [], seo: { url_pattern: pattern } } } });
      const answered = await resolveEndingPage(orgId, REF);
      expect(answered?.path ?? null, pattern).toBe(path);
      if (answered) expect(answered.path, pattern).toMatch(/^\/(?![/\\])[^\s\\]*$/);
      if (answered) expect(answered.path, pattern).not.toContain('//');
    }
  });

  it('refuses a page that is not a reference, and a page together with a redirect, when published', async () => {
    const created = await admin.post('/', { key: 'contact-us', name: 'Contact us', definition: definition() });
    const id = created.body.data.id as string;
    const SHAPE = 'ending end-general: page must be a reference to a page, /v2/pages/<page type>/<slug>/';
    for (const bad of ['/thank-you', '/v2/pages/landing-page/../', 'https://evil.example/v2/pages/landing-page/thank-you/', '//evil.example/v2/pages/a/b/', '/v2/pages/landing-page/thank-you/?next=//evil.example', '/v2/pages/landing-page/{name}/', '/v2/posts/thank-you/']) {
      const saved = await admin.patch(`/${id}/`, { definition: definition([ending({ page: bad })]) });
      expect(saved.status, bad).toBe(200);
      expect(saved.body.data.validation, bad).toEqual({ ok: false, errors: [SHAPE], warnings: [] });
      const published = await admin.post(`/${id}/publish/`);
      expect(published.status, bad).toBe(422);
      expect(published.body.details.errors.definition, bad).toEqual([SHAPE]);
      expect(await resolveEndingPage(orgId, bad), bad).toBeNull();
    }
    const both = await admin.patch(`/${id}/`, { definition: definition([ending({ redirect_url: 'https://site.example/thanks' })]) });
    expect(both.body.data.validation.errors).toEqual(['ending end-general: page and redirect_url cannot both be set: an ending goes to a page or to another address']);
    expect((await admin.post(`/${id}/publish/`)).status).toBe(422);
  });

  it('answers no page when the respondent is redirected', async () => {
    const type = await pageType();
    await page(type.id, 'thank-you');
    // The form's own confirmation address wins over every ending, as before
    const form = await publishedForm(definition(), { confirmation: { redirect_url: 'https://site.example/done' } });
    expect(await submit(form.id)).toMatchObject({ redirect_url: 'https://site.example/done', page: null });
  });

  it('answers the address in the site\'s default language', async () => {
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { default_locale: 'fr', locales: ['fr', 'en'] } } });
    const type = await pageType();
    const p = await page(type.id, 'thank-you', { locale: 'fr', title: 'Merci' });
    await prisma.pageVersion.create({ data: { pageId: p.id, locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Thank you', fields: {} } });
    expect(await resolveEndingPage(orgId, REF)).toEqual({ path: '/thank-you', title: 'Merci' });
  });
});
