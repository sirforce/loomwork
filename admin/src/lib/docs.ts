/** Versioned documentation (spec 075): what the API answers, and how the screen words it. */

export interface DocVersion {
  label: string;
  status: 'draft' | 'published' | 'archived';
  is_latest: boolean;
  indexable: boolean;
  published_at: string | null;
  created_at: string;
}

export interface DocWorkspace {
  key: string;
  name: string;
  url_pattern: string;
  locales: { locales: string[]; default_locale: string } | null;
  latest: string | null;
  versions: DocVersion[];
  maintainers?: string[];
}

export interface DocPageRow {
  id: string;
  slug: string;
  /** Its slug as a page: what the page editor opens */
  page_slug: string;
  path: string;
  parent: string | null;
  order: number;
  depth: number;
  title: string;
  status: 'draft' | 'published';
  has_unpublished_changes: boolean;
  access: { mode: 'public' | 'restricted'; tags: string[] };
  updated: string;
}

export const DOC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DOC_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

/** A slug from a title: "Getting started!" → "getting-started" */
export function slugFrom(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/, '');
}

export function labelProblem(label: string, taken: string[]): string | null {
  if (!label) return 'Give the version a label, such as 2.0.';
  if (label.toLowerCase() === 'latest') return '"latest" always means the latest version, so a version cannot be called that.';
  if (!DOC_LABEL.test(label)) return 'Use letters, digits, dots, dashes and underscores (at most 40), starting with a letter or digit.';
  if (taken.some((t) => t.toLowerCase() === label.toLowerCase())) return `There is already a version ${label}.`;
  return null;
}

/** What a version is, in a few words */
export function versionWords(v: DocVersion): string {
  if (v.status === 'draft') return 'Draft: not on the site';
  if (v.status === 'archived') return 'Archived: not on the site';
  if (v.is_latest) return 'Published: the latest version';
  return v.indexable ? 'Published: an older version, open to search engines' : 'Published: an older version, hidden from search engines';
}

/** What can be done to a version now. The API decides; this keeps buttons that cannot work off the screen. */
export function versionActions(v: DocVersion): Array<'publish' | 'make_latest' | 'archive' | 'unpublish' | 'restore' | 'delete' | 'indexable'> {
  if (v.status === 'draft') return ['publish', 'delete'];
  if (v.status === 'archived') return ['restore'];
  if (v.is_latest) return [];
  return ['make_latest', 'indexable', 'archive', 'unpublish'];
}

/** A page's address on the site, from the workspace's pattern */
export function siteAddress(pattern: string, workspace: string, version: string, path: string): string {
  return pattern.replace('{workspace}', workspace).replace('{version}', version).replace('{path}', path).replace(/\/{2,}/g, '/');
}

/** The pages that share a parent with this one, in order: what "move up" and "move down" swap among */
export function siblings(pages: DocPageRow[], page: DocPageRow): DocPageRow[] {
  return pages.filter((p) => p.parent === page.parent);
}

/** The pages a page may be moved under: not itself, nor anything below it */
export function possibleParents(pages: DocPageRow[], page: DocPageRow): DocPageRow[] {
  return pages.filter((p) => p.id !== page.id && !p.path.startsWith(`${page.path}/`));
}
