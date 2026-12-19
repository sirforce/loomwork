/**
 * Where every doc page of an environment is (spec 075): its address on the site, whether search engines may
 * index it, and its canonical. One read; used by sitemaps, llms.txt, the SEO audit and the page editor's read.
 */
import type { DocVersion, Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { docUrlPath, placePages } from './places.js';

type Db = Prisma.TransactionClient | typeof prisma;


export interface DocPlace {
  workspace: string;
  version: string;
  path: string;
  /** Its address on the site */
  urlPath: string;
  noindex: boolean;
  /** The same page in the latest version, when this is an older one and the latest has it */
  canonicalPath: string | null;
  /**
   * Anyone can reach it: its version is published, and every page above it is published and public. (A page is
   * reached through its parents, so one under a members-only or draft page is on no public list.)
   */
  delivered: boolean;
}

/**
 * Every doc page of an environment with its place; with `versionId`, the pages of that one version only (it
 * reads that version and its workspace's latest, which is all a single page's place depends on).
 */
export async function docPlaces(organizationId: string, versionId?: string | null, db: Db = prisma): Promise<Map<string, DocPlace>> {
  const out = new Map<string, DocPlace>();
  const workspaces = await db.docWorkspace.findMany({ where: { organizationId, ...(versionId && { versions: { some: { id: versionId } } }) }, include: { versions: true } });
  if (!workspaces.length) return out;
  const wanted = (v: DocVersion) => !versionId || v.id === versionId;
  const versionIds = workspaces.flatMap((w) => w.versions.filter((v) => wanted(v) || (v.isLatest && v.status === 'PUBLISHED')).map((v) => v.id));
  if (!versionIds.length) return out;
  const rows = await db.page.findMany({ where: { organizationId, docVersionId: { in: versionIds }, deletedAt: null }, select: { id: true, docVersionId: true, docSlug: true, docParentId: true, docOrder: true, status: true, accessMode: true } });
  const byVersion = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byVersion.get(row.docVersionId!) ?? [];
    list.push(row);
    byVersion.set(row.docVersionId!, list);
  }
  for (const w of workspaces) {
    const latest = w.versions.find((v) => v.isLatest && v.status === 'PUBLISHED');
    const place = (v: DocVersion) => placePages((byVersion.get(v.id) ?? []).map((r) => ({ ...r, docSlug: r.docSlug ?? '' })));
    // What the latest version offers to anyone: the canonical for the same path in older versions
    const inLatest = new Set<string>();
    type Row = (typeof rows)[number];
    const open = (row: Row) => row.status === 'PUBLISHED' && row.accessMode === 'PUBLIC';
    /** Open itself and all the way up */
    const reachable = (placed: { byId: Map<string, { row: Row }> }, row: Row): boolean => {
      for (let at: Row | undefined = row; at; at = at.docParentId ? placed.byId.get(at.docParentId)?.row : undefined) if (!open(at)) return false;
      return true;
    };
    if (latest) {
      const placed = place(latest);
      for (const p of placed.flat) if (reachable(placed, p.row)) inLatest.add(p.path);
    }
    for (const v of w.versions.filter(wanted)) {
      const placed = place(v);
      for (const p of placed.flat) {
        out.set(p.row.id, {
          workspace: w.key,
          version: v.label,
          path: p.path,
          urlPath: docUrlPath(w.urlPattern, w.key, v.label, p.path),
          noindex: !(v.status === 'PUBLISHED' && (v.isLatest || v.indexable)),
          // (A version open to search engines in its own right is its own canonical)
          canonicalPath: latest && v.id !== latest.id && !v.indexable && inLatest.has(p.path) ? docUrlPath(w.urlPattern, w.key, latest.label, p.path) : null,
          delivered: v.status === 'PUBLISHED' && reachable(placed, p.row),
        });
      }
    }
  }
  return out;
}
