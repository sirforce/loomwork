/**
 * The developer guide's sidebar (DOCS_SIDEBAR in src/lib/site.ts): every Markdown page is in exactly one group, every
 * entry has a page, and the feature pages are where readers look for them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOCS_SIDEBAR, docsHref } from '../../src/lib/site';

const dir = join(__dirname, '../../src/content/docs');
const pages = readdirSync(dir)
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replace(/\.md$/, ''));
const entries = DOCS_SIDEBAR.flatMap((g) => g.items);
const groupOf = (id: string) => DOCS_SIDEBAR.find((g) => g.items.includes(id))?.label;

describe('docs sidebar', () => {
  it('lists every page exactly once', () => {
    expect([...entries].sort()).toEqual([...pages].sort());
    expect(new Set(entries).size).toBe(entries.length);
  });

  it('has the groups in reading order, none empty', () => {
    expect(DOCS_SIDEBAR.map((g) => g.label)).toEqual([
      'Get started',
      'Content',
      'Forms and commerce',
      'Site settings',
      'Delivery',
      'Operating',
      'Build',
    ]);
    for (const g of DOCS_SIDEBAR) expect(g.items.length, g.label).toBeGreaterThan(0);
    expect(entries[0]).toBe('index');
  });

  it('puts the feature pages in their groups', () => {
    for (const id of ['forms', 'products', 'commerce', 'orders']) expect(groupOf(id)).toBe('Forms and commerce');
    for (const id of ['themes', 'analytics', 'seo', 'banners', 'social']) expect(groupOf(id)).toBe('Site settings');
    for (const id of ['team-roles', 'audit-log', 'backups', 'security']) expect(groupOf(id)).toBe('Operating');
    for (const id of ['cli', 'build-with-ai']) expect(groupOf(id)).toBe('Build');
  });

  it('keeps /docs/commerce/ and gives products and orders their own URLs', () => {
    expect(docsHref('commerce')).toBe('/docs/commerce/');
    expect(docsHref('products')).toBe('/docs/products/');
    expect(docsHref('orders')).toBe('/docs/orders/');
  });

  it('gives every page a title and a description of at most 170 characters', () => {
    for (const id of pages) {
      const src = readFileSync(join(dir, `${id}.md`), 'utf8');
      const front = src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
      expect(front, id).toMatch(/^title: .+$/m);
      const description = front.match(/^description: (.+)$/m)?.[1] ?? '';
      expect(description.length, id).toBeGreaterThan(0);
      expect(description.length, id).toBeLessThanOrEqual(170);
    }
  });
});
