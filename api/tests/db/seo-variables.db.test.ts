/**
 * Spec 072 through the routes: templates saved as written, resolved on read, unknown variables refused at save.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';

describe('SEO variables (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let n = 0;
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, headers: Record<string, string> | null, payload?: unknown) =>
    app.inject({ method, url, remoteAddress: `10.72.0.${(n++ % 250) + 1}`, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const read = async (url: string) => (await call('GET', `${url}${url.includes('?') ? '&' : '?'}auth_token=${fx.env.aDev.read}`, null)).json().data;
  const site = { name: 'Harbor Table', base_url: 'https://harbortable.example', title_separator: ' | ' };

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    expect((await call('PUT', '/v2/admin/seo/site/', key, site)).statusCode).toBe(200);
    const type = await call('POST', '/v2/admin/page-types/', key, {
      name: 'Dish', slug: 'dish',
      schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'course', name: 'Course', type: 'short_text' }, { key: 'chef', name: 'Chef', type: 'short_text' }], seo: { url_pattern: '/menu/{slug}' } },
    });
    expect(type.statusCode, type.body).toBeLessThan(300);
  });

  const dish = (slug: string, seo?: object, fields: object = { name: 'Chowder', course: 'Starter' }) =>
    call('POST', '/v2/pages/', key, { page_type: 'dish', slug, title: 'Chowder', status: 'published', fields, ...(seo && { seo }) });

  it('stores a template as written and returns the resolved text', async () => {
    const res = await dish('chowder', { title: '{item.name} | {item.chef} | {site.name}', description: '{item.course} on the {type.name} ({locale})', og_title: 'Try the {item.name}' });
    expect(res.statusCode, res.body).toBe(202);
    const page = await read('/v2/pages/dish/chowder/');
    expect(page.seo.title).toBe('Chowder | Harbor Table');
    expect(page.seo.description).toBe('Starter on the Dish (en)');
    expect(page.seo.open_graph.title).toBe('Try the Chowder');
    expect(page.seo.meta_tags).toContainEqual({ property: 'og:title', content: 'Try the Chowder' });
    // As written, for the editor
    expect(page.seo_fields).toMatchObject({ title: '{item.name} | {item.chef} | {site.name}', description: '{item.course} on the {type.name} ({locale})', variables: ['title', 'description', 'og_title'] });
    const stored = await prisma.pageVersion.findFirstOrThrow({ where: { page: { slug: 'chowder', organizationId: fx.env.aDev.id } } });
    expect((stored.seo as { title: string }).title).toBe('{item.name} | {item.chef} | {site.name}');
    // In a list too
    const list = (await read('/v2/pages/dish/')) as Array<{ slug: string; seo: { title: string } }>;
    expect(list.find((p) => p.slug === 'chowder')!.seo.title).toBe('Chowder | Harbor Table');
  });

  it('refuses an unknown variable when an item is saved, names it, and saves nothing', async () => {
    const created = await dish('bad', { title: 'Hello {site.secret}', description: '{env.DATABASE_URL}' });
    expect(created.statusCode).toBe(422);
    expect(created.body).toContain('{site.secret} is not a variable');
    expect(created.body).toContain('{env.DATABASE_URL} is not a variable');
    expect(await prisma.page.count({ where: { organizationId: fx.env.aDev.id, slug: 'bad' } })).toBe(0);
    await dish('chowder', { title: 'Fine {item.name}' });
    const patched = await call('PATCH', '/v2/pages/dish/chowder/', key, { status: 'published', seo: { og_description: '{nope}' } });
    expect(patched.statusCode).toBe(422);
    expect((await read('/v2/pages/dish/chowder/')).seo_fields).toEqual({ title: 'Fine {item.name}', variables: ['title'] });
    // Braces that are not a variable are text
    expect((await call('PATCH', '/v2/pages/dish/chowder/', key, { status: 'published', seo: { title: 'Soup { of the day }' } })).statusCode).toBe(202);
    expect((await read('/v2/pages/dish/chowder/')).seo.title).toBe('Soup { of the day }');
  });

  it('posts and collection items take variables too', async () => {
    const author = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ada', firstName: 'Ada', lastName: 'Example', email: 'ada@example.test' } });
    const post = await call('POST', '/v2/posts/', key, { slug: 'winter', title: 'Our winter menu', body: '<p>Roots.</p>', summary: 'What we cook.', status: 'published', author: author.slug, seo: { title: '{type.name}: {item.title} | {site.name}', description: '{item.summary}' } });
    expect(post.statusCode, post.body).toBe(202);
    const got = await read('/v2/posts/winter/');
    expect(got.seo).toMatchObject({ title: 'Post: Our winter menu | Harbor Table', description: 'What we cook.' });
    expect((await call('POST', '/v2/posts/', key, { slug: 'bad', title: 'x', body: 'x', status: 'draft', author: author.slug, seo: { title: '{nope}' } })).statusCode).toBe(422);
    // The page of a paged view, on a post
    await call('PATCH', '/v2/posts/winter/', key, { status: 'published', seo: { og_title: 'Blog {page_number}' } });
    expect((await read('/v2/posts/winter/?page_number=3')).seo.open_graph.title).toBe('Blog 3');
    expect((await read('/v2/posts/winter/')).seo.open_graph.title).toBe('Blog');
    // A post's older seo_title and meta_description are text, never templates
    expect((await call('POST', '/v2/posts/', key, { slug: 'older', title: 'Older', body: 'x', status: 'published', author: author.slug, seo_title: '{nope} {item.title}', meta_description: 'About {site.name}' })).statusCode).toBe(202);
    expect((await read('/v2/posts/older/')).seo).toMatchObject({ title: '{nope} {item.title}', description: 'About {site.name}' });

    expect((await call('POST', '/v2/admin/collections/', key, { name: 'Wines', key: 'wines', schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'region', name: 'Region', type: 'short_text' }], seo: { url_pattern: '/wines/{id}', title_template: '{item.name} | {type.name} | {site.name}', description_template: 'From {item.region}' } } })).statusCode).toBeLessThan(300);
    expect((await call('POST', '/v2/content/', key, { key: 'wines', status: 'published', fields: { name: 'Riesling', region: 'Mosel' } })).statusCode).toBe(202);
    const wines = (await call('GET', `/v2/content/wines/?auth_token=${fx.env.aDev.read}`, null)).json();
    expect(JSON.stringify(wines)).toContain('Riesling | Wines | Harbor Table');
    expect(JSON.stringify(wines)).toContain('From Mosel');
  });

  it('a type\'s templates name only variables that exist and fields the type defines', async () => {
    const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'dish' } });
    const fields = [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'course', name: 'Course', type: 'short_text' }];
    const patch = (seo: object) => call('PATCH', `/v2/admin/page-types/${type.id}`, key, { schema: { fields, seo: { url_pattern: '/menu/{slug}', ...seo } } });
    for (const [seo, message] of [
      [{ title_template: '{item.chef} | {site.name}' }, 'this type has no field'],
      [{ description_template: '{site.url}' }, '{site.url} is not a variable'],
      [{ title_template: '{settings.x}' }, 'is not a variable'],
    ] as Array<[object, string]>) {
      const res = await patch(seo);
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.statusCode).toBeLessThan(500);
      expect(res.body).toContain(message);
    }
    expect((await prisma.pageType.findUniqueOrThrow({ where: { id: type.id } })).schema).toMatchObject({ seo: { url_pattern: '/menu/{slug}' } });
    // The new names and the old ones
    expect((await patch({ title_template: '{item.name}, {course} | {site_name}', description_template: '{type.name}: {item.course}' })).statusCode).toBe(200);
    await dish('chowder');
    expect((await read('/v2/pages/dish/chowder/')).seo).toMatchObject({ title: 'Chowder, Starter | Harbor Table', description: 'Dish: Starter' });
    // A new collection is checked the same way
    const bad = await call('POST', '/v2/admin/collections/', key, { name: 'Wines', key: 'wines', schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }], seo: { title_template: '{item.region}' } } });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    expect(await prisma.collection.count({ where: { organizationId: fx.env.aDev.id } })).toBe(0);
  });

  it('site defaults apply where a type sets none, and are checked when saved', async () => {
    const refused = await call('PUT', '/v2/admin/seo/site/', key, { ...site, seo_defaults: { title_template: '{site.password}' } });
    expect(refused.statusCode).toBe(422);
    expect(refused.body).toContain('{site.password} is not a variable');
    for (const typo of ['{sitename}', '{item_title} | {site.name}', '{name}']) expect((await call('PUT', '/v2/admin/seo/site/', key, { ...site, seo_defaults: { title_template: typo } })).statusCode, typo).toBe(422);
    expect((await call('PUT', '/v2/admin/seo/site/', key, { ...site, seo_defaults: { title_template: '{item.name} · {site.name}', description_template: '{type.name} at {site.name}' } })).statusCode).toBe(200);
    await dish('chowder', undefined, { name: 'Chowder' });
    expect((await read('/v2/pages/dish/chowder/')).seo).toMatchObject({ title: 'Chowder · Harbor Table', description: 'Dish at Harbor Table' });
    // The stored settings hold the templates as written
    expect((await call('GET', '/v2/admin/seo/site/', key)).json().data.seo_defaults).toEqual({ title_template: '{item.name} · {site.name}', description_template: '{type.name} at {site.name}' });
  });

  it('{page_number} comes from the request on a single read', async () => {
    await dish('chowder', { title: '{item.name} {page_number} | {site.name}' });
    expect((await read('/v2/pages/dish/chowder/?page_number=4')).seo.title).toBe('Chowder 4 | Harbor Table');
    expect((await read('/v2/pages/dish/chowder/?page_number=1')).seo.title).toBe('Chowder | Harbor Table');
    expect((await read('/v2/pages/dish/chowder/')).seo.title).toBe('Chowder | Harbor Table');
    for (const bad of ['0', '-1', 'x', '100001', '1.5']) expect((await call('GET', `/v2/pages/dish/chowder/?page_number=${bad}&auth_token=${fx.env.aDev.read}`, null)).statusCode).toBe(400);
  });

  it('text stored before there were variables is shown as written, and does not get in the way of anything', async () => {
    const org = fx.env.aDev.id;
    // As an older version of the API stored them: braces that were never variables, and no note of any
    const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: org, slug: 'dish' } });
    await prisma.pageType.update({ where: { id: type.id }, data: { schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'author', name: 'Author', type: 'component' }], seo: { url_pattern: '/menu/{slug}', title_template: '{name} by {author.name} {gone}' } } } });
    const page = await prisma.page.create({
      data: { organizationId: org, slug: 'legacy', status: 'PUBLISHED', publishedAt: new Date(), pageTypeId: type.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', isDraft: false, title: 'Legacy', fields: { name: 'Soup', author: { name: 'Ada' } }, seo: { description: 'How to use {title} and {whatever} in a theme', og_title: 'Hello {name}' } }] } },
    });
    const seen = await read('/v2/pages/dish/legacy/');
    expect(seen.seo).toMatchObject({ title: 'Soup by Ada', description: 'How to use {title} and {whatever} in a theme' });
    expect(seen.seo.open_graph.title).toBe('Hello {name}');

    // Saving something else, the way the Admin UI does (only what changed): accepted, and the old text is untouched
    expect((await call('PATCH', '/v2/pages/dish/legacy/', key, { status: 'published', fields: { name: 'Stew' }, seo: { noindex: false } })).statusCode).toBe(202);
    const after = await read('/v2/pages/dish/legacy/');
    expect(after.seo).toMatchObject({ title: 'Stew by Ada', description: 'How to use {title} and {whatever} in a theme' });
    expect(after.seo_fields.variables).toBeUndefined();
    // Changed to a text with a variable in it: from then on that field is filled, and noted as such
    expect((await call('PATCH', '/v2/pages/dish/legacy/', key, { status: 'published', seo: { description: 'All about {item.name}' } })).statusCode).toBe(202);
    const changed = await read('/v2/pages/dish/legacy/');
    expect(changed.seo.description).toBe('All about Stew');
    expect(changed.seo_fields.variables).toEqual(['description']);
    expect(changed.seo.open_graph.title).toBe('Hello {name}');

    // Duplicating it copies the text as it is, with its note
    const { duplicateById } = await import('../../src/modules/content/by-id.js');
    await duplicateById(org, 'PAGE', page.id);
    const copy = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: { startsWith: 'legacy-' } }, include: { versions: true } });
    expect(copy.versions[0]!.seo).toMatchObject({ og_title: 'Hello {name}', description: 'All about {item.name}', variables: ['description'] });

    // The type can still be edited while its old title template stays as it is, and the site saved
    expect((await call('PATCH', `/v2/admin/page-types/${type.id}`, key, { name: 'Dishes', schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }], seo: { url_pattern: '/menu/{slug}', title_template: '{name} by {author.name} {gone}' } } })).statusCode).toBe(200);
    await prisma.organization.update({ where: { id: org }, data: { settings: { site: { ...site, posts: { title_template: '{title} by {author.name}' } } } } });
    expect((await call('PUT', '/v2/admin/seo/site/', key, { ...site, name: 'Harbor Table & Bar', posts: { title_template: '{title} by {author.name}' } })).statusCode).toBe(200);
    // Changing such a template is when it is checked
    expect((await call('PUT', '/v2/admin/seo/site/', key, { ...site, posts: { title_template: '{title} by {author.name}!' } })).statusCode).toBe(422);

    // And a package that holds all this imports
    const pkg = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
    const report = await importPackage(fx.env.aProd.id, pkg, { mode: 'merge' });
    expect(report.created.pages ?? 0).toBeGreaterThanOrEqual(1);
    const theirs = (await call('GET', `/v2/pages/dish/legacy/?auth_token=${fx.env.aProd.read}`, null)).json().data;
    expect(theirs.seo.open_graph.title).toBe('Hello {name}');
  });

  it('lists the variables, to a write key only', async () => {
    const res = await call('GET', '/v2/admin/seo/variables/', key);
    expect(res.statusCode).toBe(200);
    expect(res.json().data.variables.map((v: { written: string }) => v.written)).toEqual(['{item.title}', '{item.slug}', '{item.summary}', '{item.<field>}', '{site.name}', '{type.name}', '{locale}', '{page_number}']);
    expect((await call('GET', '/v2/admin/seo/variables/', fx.bearer(fx.env.aDev.read))).statusCode).toBe(403);
    expect((await call('GET', '/v2/admin/seo/variables/', null)).statusCode).toBe(401);
    expect((await call('GET', '/v2/admin/seo/variables/', fx.as('aViewer', 'aDev'))).statusCode).toBe(200);
  });

  it('an export and an import carry templates unchanged', async () => {
    const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'dish' } });
    await call('PATCH', `/v2/admin/page-types/${type.id}`, key, { schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }], seo: { url_pattern: '/menu/{slug}', description_template: 'About {item.name}' } } });
    await call('PUT', '/v2/admin/seo/site/', key, { ...site, seo_defaults: { title_template: '{item.name} · {site.name}' } });
    await dish('chowder', { og_title: 'Try the {item.name} at {site.name}' }, { name: 'Chowder' });
    const pkg = JSON.parse(JSON.stringify(await exportPackage(fx.env.aDev.id, { includeMedia: 'inline' })));
    const text = JSON.stringify(pkg);
    for (const written of ['Try the {item.name} at {site.name}', 'About {item.name}', '{item.name} · {site.name}']) expect(text).toContain(written);
    expect(text).not.toContain('Try the Chowder');
    await importPackage(fx.env.aProd.id, pkg, { mode: 'merge' });
    const theirs = (await call('GET', `/v2/pages/dish/chowder/?auth_token=${fx.env.aProd.read}`, null)).json().data;
    expect(theirs.seo_fields).toEqual({ og_title: 'Try the {item.name} at {site.name}', variables: ['og_title'] });
    expect(theirs.seo).toMatchObject({ title: 'Chowder · Harbor Table', description: 'About Chowder' });
    expect(theirs.seo.open_graph.title).toBe('Try the Chowder at Harbor Table');
  });
});
