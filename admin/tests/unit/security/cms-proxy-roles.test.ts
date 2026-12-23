import { describe, it, expect } from 'vitest';
import { cmsRequiredRole, editorMaySaveSite, isSiteSettingsWrite } from '../../../src/lib/cms-proxy-rules';

/**
 * The CMS proxy uses the environment's write key, which the API treats as Admin, so the API's own role checks never
 * fire for Admin UI users. These rules are the only thing standing between an Editor and Admin-only settings; they
 * follow the task-by-role table in website/src/content/docs/team-roles.md.
 */
type Row = [method: string, path: string, role: 'VIEWER' | 'EDITOR' | 'ADMIN'];

const table: Row[] = [
  // Content: Viewer reads, Editor changes
  ['GET', 'pages', 'VIEWER'],
  ['POST', 'pages', 'EDITOR'],
  ['PATCH', 'content/products/items/1', 'EDITOR'],
  ['DELETE', 'media/m1', 'EDITOR'],
  ['POST', 'authors', 'EDITOR'],

  // Content types and collection schemas: everyone reads (the editor needs them), Admins change them
  ['GET', 'admin/page-types', 'VIEWER'],
  ['POST', 'admin/page-types', 'ADMIN'],
  ['PATCH', 'admin/page-types/pt1', 'ADMIN'],
  ['DELETE', 'admin/page-types/pt1', 'ADMIN'],
  ['GET', 'admin/components', 'VIEWER'],
  ['PATCH', 'admin/components/hero', 'ADMIN'],
  ['POST', 'admin/page-types/pt1/components/hero/separate', 'ADMIN'],
  ['GET', 'admin/collections', 'VIEWER'],
  ['POST', 'admin/collections', 'ADMIN'],
  ['PATCH', 'admin/collections/c1', 'ADMIN'],
  ['DELETE', 'admin/collections/c1', 'ADMIN'],

  // Environment settings
  ['GET', 'admin/organization', 'VIEWER'],
  ['PATCH', 'admin/organization', 'ADMIN'],
  ['GET', 'admin/locales', 'VIEWER'],
  ['POST', 'admin/locales', 'ADMIN'],
  ['PATCH', 'admin/locales/default', 'ADMIN'],

  // Site settings (SEO, theme, banners, social): read by all, saved by Admins (Editors: see editorMaySaveSite)
  ['GET', 'admin/seo/site', 'VIEWER'],
  ['PUT', 'admin/seo/site', 'ADMIN'],
  ['GET', 'admin/seo/audit', 'VIEWER'],

  // Share cards (spec 070): everyone reads; an Editor may ask for a redraw (the API keeps "redraw all" for Admins)
  ['GET', 'admin/seo/share-cards', 'VIEWER'],
  ['GET', 'admin/seo/share-cards/page/p1', 'VIEWER'],
  ['POST', 'admin/seo/share-cards/redraw', 'EDITOR'],
  ['DELETE', 'admin/seo/share-cards/page/p1', 'EDITOR'],
  ['POST', 'admin/seo/anything-else', 'ADMIN'],

  // Review notes (spec 071): Viewers read, add and reply. The API decides who may edit (the author), resolve
  // (Editors) and delete (Admins) from the signed identity
  ['GET', 'content/page/p1/notes', 'VIEWER'],
  ['POST', 'content/page/p1/notes', 'VIEWER'],
  ['POST', 'content/post/p1/notes/n1/replies', 'VIEWER'],
  ['PATCH', 'content/collection_item/i1/notes/n1', 'VIEWER'],
  ['POST', 'content/page/p1/notes/n1/resolve', 'VIEWER'],
  ['DELETE', 'content/page/p1/notes/n1', 'VIEWER'],
  ['GET', 'admin/content-notes/summary', 'VIEWER'],
  ['GET', 'admin/content-notes/mentionable', 'VIEWER'],
  ['POST', 'admin/content-notes/summary', 'ADMIN'],
  // Not notes: other writes on an item keep their rule
  ['POST', 'content/page/p1/workflow/start', 'EDITOR'],
  ['POST', 'content/page/p1/preview', 'EDITOR'],

  // Redirects: Editors
  ['GET', 'admin/redirects', 'VIEWER'],
  ['POST', 'admin/redirects', 'EDITOR'],
  ['PATCH', 'admin/redirects/r1', 'EDITOR'],
  ['DELETE', 'admin/redirects/r1', 'EDITOR'],

  // Authors: Editors create and edit, Admins delete (as the API documents)
  ['GET', 'admin/authors', 'VIEWER'],
  ['POST', 'admin/authors', 'EDITOR'],
  ['PATCH', 'admin/authors/a1', 'EDITOR'],
  ['DELETE', 'admin/authors/a1', 'ADMIN'],

  // Dashboard
  ['GET', 'admin/overview', 'VIEWER'],

  // Keys, webhooks, members, backups, transfer, audit log: Admin for every method
  ['GET', 'admin/tokens', 'ADMIN'],
  ['GET', 'admin/webhooks', 'ADMIN'],
  ['POST', 'admin/webhooks/w1/test', 'ADMIN'],
  ['GET', 'admin/users', 'ADMIN'],
  ['POST', 'admin/users/invite', 'ADMIN'],
  ['POST', 'admin/auth/register', 'ADMIN'],
  ['GET', 'admin/backups', 'ADMIN'],
  ['POST', 'admin/backups/b1/restore', 'ADMIN'],
  ['POST', 'admin/export', 'ADMIN'],
  ['POST', 'admin/import', 'ADMIN'],
  ['POST', 'admin/verify', 'ADMIN'],
  ['GET', 'admin/backups/b1/verify', 'ADMIN'],
  ['GET', 'admin/audit', 'ADMIN'],
  ['GET', 'admin/audit/export.csv', 'ADMIN'],

  // Forms through the content proxy follow the forms proxy's rules
  ['GET', 'admin/forms', 'VIEWER'],
  ['GET', 'admin/forms/f1/export.csv', 'VIEWER'],
  ['POST', 'admin/forms', 'EDITOR'],
  ['POST', 'admin/forms/f1/publish', 'EDITOR'],
  ['PATCH', 'admin/forms/submissions/s1', 'EDITOR'],
  ['DELETE', 'admin/forms/f1', 'ADMIN'],

  // Commerce through the content proxy follows the commerce proxy's rules
  ['GET', 'admin/commerce/orders', 'VIEWER'],
  ['PATCH', 'admin/commerce/orders/o1', 'EDITOR'],
  ['GET', 'admin/commerce/settings', 'ADMIN'],
  ['PATCH', 'admin/commerce/providers/stripe', 'ADMIN'],
  ['POST', 'admin/commerce/catalog/install', 'ADMIN'],

  // Hooks (spec 067): a gate can refuse the environment's work and holds a signing secret
  ['GET', 'admin/hooks', 'ADMIN'],
  ['POST', 'admin/hooks/gates', 'ADMIN'],
  ['PATCH', 'admin/hooks/gates/g1', 'ADMIN'],
  ['POST', 'admin/hooks/gates/g1/rotate-secret', 'ADMIN'],
  ['POST', 'admin/hooks/gates/g1/test', 'ADMIN'],
  ['DELETE', 'admin/hooks/gates/g1', 'ADMIN'],

  // Finding items and their ids (spec 051): everyone who can read content
  ['GET', 'admin/content-items', 'VIEWER'],

  // Who is editing an item (spec 076): everyone who can open it; the API decides who may hold the lock
  ['GET', 'content/page/abc/presence', 'VIEWER'],
  ['POST', 'content/page/abc/presence', 'VIEWER'],
  ['DELETE', 'content/post/abc/presence', 'VIEWER'],
  ['GET', 'content/collection_item/abc/presence/stream', 'VIEWER'],
  ['POST', 'content/page/abc/presence/take-over', 'VIEWER'],

  // Who has a page type, a collection or a component open (spec 079): everyone who can read the content model;
  // the API decides who may hold the lock (Admins and Owners)
  ['GET', 'admin/page-types/t1/presence', 'VIEWER'],
  ['POST', 'admin/page-types/t1/presence', 'VIEWER'],
  ['DELETE', 'admin/collections/c1/presence', 'VIEWER'],
  ['GET', 'admin/components/hero/presence/stream', 'VIEWER'],
  ['POST', 'admin/components/hero/presence/take-over', 'VIEWER'],
  // ...and nothing else that has the word in it
  ['PATCH', 'admin/components/presence', 'ADMIN'],
  ['DELETE', 'admin/components/presence', 'ADMIN'],
  ['POST', 'admin/page-types/t1/presence/restore', 'ADMIN'],
  ['POST', 'admin/page-types/t1/presence/take-over/more', 'ADMIN'],
  ['POST', 'admin/page-types/t1/versions/presence', 'ADMIN'],
  ['POST', 'admin/webhooks/w1/presence', 'ADMIN'],
  ['POST', 'admin/tokens/t1/presence', 'ADMIN'],

  // Documentation (spec 075): Viewers read, Editors write pages and reach the version routes (the API lets only
  // maintainers and Admins through there), Admins manage workspaces
  ['GET', 'admin/docs', 'VIEWER'],
  ['GET', 'admin/docs/api', 'VIEWER'],
  ['GET', 'admin/docs/api/versions/1.0/pages', 'VIEWER'],
  ['POST', 'admin/docs/api/versions/1.0/pages', 'EDITOR'],
  ['PATCH', 'admin/docs/api/versions/1.0/pages/intro', 'EDITOR'],
  ['DELETE', 'admin/docs/api/versions/1.0/pages/intro', 'EDITOR'],
  ['POST', 'admin/docs/api/versions', 'EDITOR'],
  ['PATCH', 'admin/docs/api/versions/1.0', 'EDITOR'],
  ['POST', 'admin/docs/api/versions/1.0/make-latest', 'EDITOR'],
  ['DELETE', 'admin/docs/api/versions/1.0', 'EDITOR'],
  ['POST', 'admin/docs', 'ADMIN'],
  ['PATCH', 'admin/docs/api', 'ADMIN'],
  ['DELETE', 'admin/docs/api', 'ADMIN'],
  ['POST', 'admin/docs/review-workflow', 'ADMIN'],
  // (A workspace cannot make itself an Editor's by its key)
  ['DELETE', 'admin/docs/versions', 'ADMIN'],

  // Anything new under admin/ is Admin-only until someone decides otherwise
  ['GET', 'admin/something-new', 'ADMIN'],
  ['POST', 'admin/something-new', 'ADMIN'],
];

describe('cmsRequiredRole: the role table, as enforced by the content proxy', () => {
  it.each(table)('%s %s needs %s', (method, path, role) => {
    expect(cmsRequiredRole(method, path.split('/'))).toBe(role);
  });
});

describe('site settings: Editors may save banners and social links only', () => {
  const current = {
    name: 'Ember',
    base_url: 'https://ember.example',
    theme: { colors: { primary: '#aa3300' } },
    banners: [{ id: 'b1', message: 'Closed Monday' }],
    social: [{ network: 'instagram', url: 'https://instagram.com/ember' }],
  };

  it('recognises the site settings write', () => {
    expect(isSiteSettingsWrite('PUT', ['admin', 'seo', 'site'])).toBe(true);
    expect(isSiteSettingsWrite('GET', ['admin', 'seo', 'site'])).toBe(false);
    expect(isSiteSettingsWrite('PUT', ['admin', 'seo', 'audit'])).toBe(false);
  });

  it('allows a save that changes only banners, social links or sharing', () => {
    expect(editorMaySaveSite(current, { ...current, banners: [] })).toBe(true);
    expect(editorMaySaveSite(current, { ...current, social: [], sharing: { networks: ['x'] } })).toBe(true);
    // Key order and unchanged nested values don't matter
    const { name, ...rest } = current;
    expect(editorMaySaveSite(current, { ...rest, banners: [], name })).toBe(true);
    expect(editorMaySaveSite(current, { ...current, theme: { colors: { primary: '#aa3300' } } })).toBe(true);
  });

  it('refuses a save that changes the theme or any SEO setting', () => {
    expect(editorMaySaveSite(current, { ...current, theme: { colors: { primary: '#000000' } } })).toBe(false);
    expect(editorMaySaveSite(current, { ...current, base_url: 'https://evil.example' })).toBe(false);
    expect(editorMaySaveSite(current, { ...current, noindex: true })).toBe(false);
    const { theme: _theme, ...withoutTheme } = current;
    expect(editorMaySaveSite(current, withoutTheme)).toBe(false);
  });

  it('refuses anything that is not a settings object', () => {
    expect(editorMaySaveSite(current, null)).toBe(false);
    expect(editorMaySaveSite(current, [])).toBe(false);
    expect(editorMaySaveSite(current, 'x')).toBe(false);
  });
});
