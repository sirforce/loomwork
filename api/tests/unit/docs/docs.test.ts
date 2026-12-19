/** Spec 075: the pure parts of versioned documentation: the tree, addresses, names and what the routes accept. */
import { describe, it, expect } from 'vitest';
import { docUrlPath, generatedPageSlug, placePages } from '../../../src/modules/docs/places.js';
import { maintains } from '../../../src/modules/docs/docs.service.js';
import { createDocPageSchema, createVersionSchema, createWorkspaceSchema, updateDocPageSchema, updateVersionSchema, updateWorkspaceSchema } from '../../../src/modules/docs/docs.types.js';
import type { Actor } from '../../../src/shared/actor/index.js';

const row = (id: string, parent: string | null, order = 0) => ({ id, docSlug: id, docParentId: parent, docOrder: order });

describe('placePages', () => {
  it('builds the tree in order, with paths', () => {
    const { roots, flat, byId } = placePages([row('upgrade', 'guides', 1), row('linux', 'install'), row('guides', null, 1), row('install', 'guides', 0), row('intro', null, 0)]);
    expect(flat.map((p) => [p.path, p.depth])).toEqual([['intro', 0], ['guides', 0], ['guides/install', 1], ['guides/install/linux', 2], ['guides/upgrade', 1]]);
    expect(roots.map((p) => p.row.id)).toEqual(['intro', 'guides']);
    expect(byId.get('linux')!.segments).toEqual(['guides', 'install', 'linux']);
  });

  it('orders by order, then by slug', () => {
    expect(placePages([row('b', null, 2), row('c', null, 1), row('a', null, 2)]).flat.map((p) => p.row.id)).toEqual(['c', 'a', 'b']);
  });

  it('leaves out a page whose parent is not there, with everything under it', () => {
    const { flat } = placePages([row('intro', null), row('install', 'hidden'), row('linux', 'install')]);
    expect(flat.map((p) => p.row.id)).toEqual(['intro']);
  });

  it('does not follow a loop', () => {
    const { flat } = placePages([row('a', 'b'), row('b', 'a'), row('top', null)]);
    expect(flat.map((p) => p.row.id)).toEqual(['top']);
  });

  it('stops at a depth no write allows', () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(`p${i}`, i === 0 ? null : `p${i - 1}`));
    expect(placePages(rows).flat.length).toBeLessThanOrEqual(13);
  });

  it('places five thousand pages quickly', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => row(`p${i}`, i < 50 ? null : `p${i % 50}`, i));
    const started = Date.now();
    expect(placePages(rows).flat).toHaveLength(5000);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('docUrlPath', () => {
  it('fills in the pattern', () => {
    expect(docUrlPath('/docs/{workspace}/{version}/{path}', 'api', '2.0', 'guides/install')).toBe('/docs/api/2.0/guides/install');
    expect(docUrlPath('/reference/{version}/{path}', 'api', '2.0', 'intro')).toBe('/reference/2.0/intro');
    expect(docUrlPath('/{path}', 'api', '2.0', 'intro')).toBe('/intro');
  });

  it('always gives one leading slash, no doubled ones and no trailing one', () => {
    expect(docUrlPath('docs/{path}/', 'api', '2.0', 'intro')).toBe('/docs/intro');
    expect(docUrlPath('//docs//{path}', 'api', '2.0', 'a/b')).toBe('/docs/a/b');
  });
});

describe('generatedPageSlug', () => {
  it('is made of the version and the name there, and is a slug', () => {
    const slug = generatedPageSlug('cmx9ABCdef0123456789', 'install');
    expect(slug).toMatch(/^doc-[a-z0-9]+-install$/);
    expect(generatedPageSlug('cmx9ABCdef0123456789', 'install')).toBe(slug);
    expect(generatedPageSlug('cmx9ABCdef0123456780', 'install')).not.toBe(slug);
    expect(generatedPageSlug('v', 'a'.repeat(300)).length).toBeLessThanOrEqual(255);
  });
});

describe('maintains', () => {
  const person = (role: string, email = 'ed@example.com', superAdmin = false) => ({ type: 'admin_user', id: 'u', email, role, super_admin: superAdmin }) as unknown as Actor;
  const workspace = { maintainers: ['ed@example.com'] };
  it('Admins, Owners, super admins and a bare key do', () => {
    for (const role of ['ADMIN', 'OWNER']) expect(maintains(person(role, 'x@example.com'), workspace)).toBe(true);
    expect(maintains(person('VIEWER', 'x@example.com', true), workspace)).toBe(true);
    expect(maintains({ type: 'api_key' } as unknown as Actor, workspace)).toBe(true);
  });
  it('an Editor only when named, whatever the case of the address', () => {
    expect(maintains(person('EDITOR'), workspace)).toBe(true);
    expect(maintains(person('EDITOR', 'Ed@Example.com'), workspace)).toBe(true);
    expect(maintains(person('EDITOR', 'other@example.com'), workspace)).toBe(false);
    expect(maintains(person('EDITOR'), { maintainers: null })).toBe(false);
    expect(maintains(person('EDITOR'), { maintainers: 'ed@example.com' })).toBe(false);
  });
  it('a Viewer never, named or not', () => {
    expect(maintains(person('VIEWER'), workspace)).toBe(false);
  });
});

describe('what the routes accept', () => {
  const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;

  it('workspaces', () => {
    expect(ok(createWorkspaceSchema, { key: 'api', name: 'API docs' })).toBe(true);
    expect(ok(createWorkspaceSchema, { key: 'api', name: 'API docs', maintainers: ['ed@example.com'], url_pattern: '/reference/{version}/{path}', locales: { locales: ['en', 'pt-BR'], default_locale: 'en' } })).toBe(true);
    for (const bad of [{ key: 'API', name: 'x' }, { key: 'a_b', name: 'x' }, { key: '-a', name: 'x' }, { key: 'a'.repeat(61), name: 'x' }, { key: 'api', name: ' ' }, { key: 'api', name: 'x'.repeat(101) }, { key: 'api', name: 'x', maintainers: ['not an address'] }, { key: 'api', name: 'x', maintainers: Array(51).fill('a@b.co') }, { key: 'api', name: 'x', more: 1 }]) {
      expect(ok(createWorkspaceSchema, bad), JSON.stringify(bad).slice(0, 80)).toBe(false);
    }
    expect(ok(updateWorkspaceSchema, { key: 'other' })).toBe(false);
  });

  it('URL patterns', () => {
    const pattern = (url_pattern: string) => ok(createWorkspaceSchema, { key: 'api', name: 'x', url_pattern });
    for (const good of ['/docs/{workspace}/{version}/{path}', '/{path}', '/help/{version}/{path}', '/docs/v-{version}/{path}']) expect(pattern(good), good).toBe(true);
    for (const bad of ['/docs/{version}', 'docs/{path}', '/docs/{path}/{secret}', '/docs//{path}', '/docs/../{path}', 'https://evil.example/{path}', '/docs/{path}?x=1', '/docs/{path}#x', '/docs/{path} ', '/docs/<script>/{path}', `/${'a'.repeat(200)}/{path}`]) expect(pattern(bad), bad).toBe(false);
  });

  it('versions', () => {
    for (const good of ['1.0', '2.0-rc_1', 'next', '2026-12', 'v2']) expect(ok(createVersionSchema, { label: good }), good).toBe(true);
    for (const bad of ['latest', 'LATEST', '', ' 1.0', '1 0', '.hidden', '-x', 'a/b', '..', 'x'.repeat(41), '1.0\n', 'é']) expect(ok(createVersionSchema, { label: bad }), JSON.stringify(bad)).toBe(false);
    expect(ok(createVersionSchema, { label: '2.0', copy_from: 'latest' })).toBe(true);
    expect(ok(createVersionSchema, { label: '2.0', copy_from: null })).toBe(true);
    expect(ok(createVersionSchema, { label: '2.0', copy_from: 'a/b' })).toBe(false);
    expect(ok(updateVersionSchema, {})).toBe(false);
    expect(ok(updateVersionSchema, { is_latest: true })).toBe(false);
    expect(ok(updateVersionSchema, { status: 'published', indexable: true, label: '2.1' })).toBe(true);
  });

  it('pages', () => {
    expect(createDocPageSchema.parse({ slug: 'intro', title: ' Introduction ' })).toMatchObject({ slug: 'intro', title: 'Introduction', body: '', status: 'draft' });
    for (const bad of [{ slug: 'Intro', title: 'x' }, { slug: 'a b', title: 'x' }, { slug: 'a/b', title: 'x' }, { slug: 'intro' }, { slug: 'intro', title: 'x'.repeat(256) }, { slug: 'intro', title: 'x', body: 'x'.repeat(100_001) }, { slug: 'intro', title: 'x', summary: 'x'.repeat(501) }, { slug: 'intro', title: 'x', order: -1 }, { slug: 'intro', title: 'x', order: 1.5 }, { slug: 'intro', title: 'x', parent: 'A' }, { slug: 'intro', title: 'x', status: 'live' }, { slug: 'intro', title: 'x', page_type: 'guide' }, { slug: 'intro', title: 'x', docVersionId: 'other' }]) {
      expect(ok(createDocPageSchema, bad), JSON.stringify(bad).slice(0, 80)).toBe(false);
    }
    expect(ok(updateDocPageSchema, { parent: null, order: 0 })).toBe(true);
    expect(ok(updateDocPageSchema, { access: { mode: 'restricted', tags: ['members'] } })).toBe(true);
    expect(ok(updateDocPageSchema, { id: 'x' })).toBe(false);
  });
});
