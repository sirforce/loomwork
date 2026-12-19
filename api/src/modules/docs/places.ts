/**
 * Where doc pages are (spec 075): their paths in a version's tree, and what follows from the version they are
 * in for search engines. Pure functions over rows, shared by delivery, the sitemap and the admin lists.
 */
/** No write makes a tree deeper than this (`MAX_DOC_DEPTH`); what is deeper anyway is left out */
export const MAX_TREE_DEPTH = 6;

export interface PlacedRow {
  id: string;
  docSlug: string;
  docParentId: string | null;
  docOrder: number;
}

export interface Placed<T extends PlacedRow> {
  row: T;
  /** Its ancestors' slugs and its own */
  segments: string[];
  path: string;
  depth: number;
  children: Array<Placed<T>>;
}

/**
 * The tree of a version's pages, in order (by `docOrder`, then slug). A page whose parent is not among the rows
 * (it is in the trash, or the reader may not see it) is left out with everything under it: a page is reached
 * through its parents. A loop, which the writes refuse, would be left out the same way.
 */
export function placePages<T extends PlacedRow>(rows: T[]): { roots: Array<Placed<T>>; byId: Map<string, Placed<T>>; flat: Array<Placed<T>> } {
  const byParent = new Map<string | null, T[]>();
  for (const row of rows) {
    const list = byParent.get(row.docParentId) ?? [];
    list.push(row);
    byParent.set(row.docParentId, list);
  }
  const byId = new Map<string, Placed<T>>();
  const flat: Array<Placed<T>> = [];
  const build = (parent: Placed<T> | null, depth: number): Array<Placed<T>> => {
    if (depth >= MAX_TREE_DEPTH) return [];
    const children = (byParent.get(parent ? parent.row.id : null) ?? []).slice().sort((a, b) => a.docOrder - b.docOrder || (a.docSlug < b.docSlug ? -1 : 1));
    return children.map((row) => {
      const segments = [...(parent?.segments ?? []), row.docSlug];
      const placed: Placed<T> = { row, segments, path: segments.join('/'), depth, children: [] };
      byId.set(row.id, placed);
      flat.push(placed);
      placed.children = build(placed, depth + 1);
      return placed;
    });
  };
  const roots = build(null, 0);
  return { roots, byId, flat };
}

/** A workspace's URL pattern filled in: `/docs/{workspace}/{version}/{path}` → `/docs/api/2.0/guides/install` */
export function docUrlPath(pattern: string, workspace: string, version: string, path: string): string {
  const filled = pattern.replaceAll('{workspace}', workspace).replaceAll('{version}', version).replaceAll('{path}', path);
  return `/${filled.replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');
}

/** The slug a doc page has as a page: unique in the environment, and never typed by anyone */
export function generatedPageSlug(versionId: string, docSlug: string): string {
  return `doc-${versionId.slice(-10).toLowerCase().replace(/[^a-z0-9]/g, '')}-${docSlug}`.slice(0, 255).replace(/-+$/, '');
}
