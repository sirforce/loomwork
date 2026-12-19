/**
 * Versioned documentation workspaces (spec 075). A workspace has versions, one of them the latest; a version
 * has a tree of doc pages, which are ordinary pages with a version, a name in it, a parent and an order.
 */
import { Prisma, type DocVersion, type DocWorkspace, type PageVersion } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { releasedSlug } from '../../shared/database/slug-release.js';
import type { Actor } from '../../shared/actor/index.js';
import { PagesService } from '../pages/pages.service.js';
import { localizationService } from '../localization/localization.service.js';
import { membersOf } from '../notes/members.js';
import { workflowService } from '../workflow/workflow.service.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import { accessOf, visibleTo } from '../visitor-access/access.js';
import { hideRestrictedReferencesIn } from '../content/hide-references.js';
import { loadSeoContext } from '../seo/site.service.js';
import { withMedia } from '../seo/seo-media.js';
import { withCards } from '../share-cards/lookup.js';
import { localesById, pageSubject, resolveSubject } from '../seo/seo-items.js';
import { versionView as textVersion } from '../versions/stale.js';

/** The version of a doc page's text (spec 076). Not `version`: on a doc page that is the documentation's version. */
const textFacts = (text: Parameters<typeof textVersion>[0]) => {
  const facts = textVersion(text);
  return { text_version: facts.version, text_saved_at: facts.version_saved_at, text_saved_by: facts.version_saved_by };
};
import { docUrlPath, generatedPageSlug, placePages, type Placed } from './places.js';
import { MAX_DOC_DEPTH, MAX_DOC_PAGES, type CreateDocPageInput, type CreateVersionInput, type CreateWorkspaceInput, type UpdateDocPageInput, type UpdateVersionInput, type UpdateWorkspaceInput } from './docs.types.js';

const pages = new PagesService();
const conflict = (message: string) => new ApiError({ status: 409, code: 'CONFLICT', message });
const statusOf = (s: DocVersion['status']) => s.toLowerCase() as 'draft' | 'published' | 'archived';
type Db = Prisma.TransactionClient | typeof prisma;

export const REVIEW_WORKFLOW_NAME = 'Documentation review';

const versionView = (v: DocVersion) => ({ label: v.label, status: statusOf(v.status), is_latest: v.isLatest, indexable: v.isLatest || v.indexable, published_at: v.publishedAt?.toISOString() ?? null, created_at: v.createdAt.toISOString() });
const byNewest = (a: DocVersion, b: DocVersion) => Number(b.isLatest) - Number(a.isLatest) || b.createdAt.getTime() - a.createdAt.getTime();

function workspaceView(w: DocWorkspace & { versions: DocVersion[] }, all: boolean) {
  const versions = w.versions.filter((v) => all || v.status === 'PUBLISHED').sort(byNewest);
  return {
    key: w.key,
    name: w.name,
    url_pattern: w.urlPattern,
    locales: (w.locales as { locales: string[]; default_locale: string } | null) ?? null,
    latest: versions.find((v) => v.isLatest)?.label ?? null,
    versions: versions.map(versionView),
    ...(all && { maintainers: (w.maintainers as string[]) ?? [], created_at: w.createdAt.toISOString(), updated_at: w.updatedAt.toISOString() }),
  };
}

/** Whether this person looks after the workspace: an Admin of the environment, a bare key, or a maintainer who is at least an Editor */
export function maintains(actor: Actor, workspace: { maintainers: unknown }): boolean {
  if (actor.type === 'api_key' || actor.type === 'system') return true;
  if (actor.type !== 'admin_user') return false;
  if (actor.super_admin || actor.role === 'ADMIN' || actor.role === 'OWNER') return true;
  if (actor.role !== 'EDITOR') return false;
  const maintainers = Array.isArray(workspace.maintainers) ? (workspace.maintainers as unknown[]) : [];
  return maintainers.includes(actor.email.toLowerCase());
}

/** A doc page without its text */
const LIGHT = { id: true, slug: true, docSlug: true, docParentId: true, docOrder: true, status: true, accessMode: true, accessTags: true, updatedAt: true } as const;
type LightRow = Omit<Prisma.PageGetPayload<{ select: typeof LIGHT }>, 'docSlug'> & { docSlug: string };
/** The version of a page's text a list shows: its title and summary, never its body */
interface Shown {
  id: string;
  locale: string;
  title: string;
  isDraft: boolean;
  versionNumber: number;
  summary: string | null;
}
export interface DocTreeNode {
  slug: string;
  path: string;
  title: string;
  summary: string | null;
  children: DocTreeNode[];
}

export class DocsService {
  // -------------------------------------------------------------------------------------------------------------
  // Workspaces

  private async workspace(organizationId: string, key: string, db: Db = prisma) {
    const w = await db.docWorkspace.findUnique({ where: { organizationId_key: { organizationId, key } }, include: { versions: true } });
    if (!w) throw ApiError.notFound('Documentation workspace');
    return w;
  }

  /** For the routes' role check */
  async workspaceRow(organizationId: string, key: string) {
    return this.workspace(organizationId, key);
  }

  private async version(organizationId: string, key: string, label: string, db: Db = prisma) {
    const w = await this.workspace(organizationId, key, db);
    const v = w.versions.find((x) => x.label === label);
    if (!v) throw ApiError.notFound('Version');
    return { workspace: w, version: v };
  }

  async listWorkspaces(organizationId: string) {
    const rows = await prisma.docWorkspace.findMany({ where: { organizationId }, include: { versions: true }, orderBy: { name: 'asc' } });
    return rows.map((w) => workspaceView(w, true));
  }

  async getWorkspace(organizationId: string, key: string) {
    return workspaceView(await this.workspace(organizationId, key), true);
  }

  /** Maintainers must be members of the environment who can write content there */
  private async checkedMaintainers(organizationId: string, emails: string[] | undefined): Promise<string[] | undefined> {
    if (emails === undefined) return undefined;
    const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()))];
    if (!wanted.length) return [];
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
    const members = org?.externalId ? await membersOf(org.externalId) : null;
    if (!members) throw new ApiError({ status: 503, code: 'MEMBERS_UNAVAILABLE', message: 'Who is a member of this environment could not be checked just now, so the maintainers were not changed. Try again in a moment.' });
    const writers = new Set(members.filter((m) => m.role !== 'VIEWER').map((m) => m.email.toLowerCase()));
    const unknown = wanted.filter((e) => !writers.has(e));
    if (unknown.length) throw ApiError.validationError({ maintainers: [`Not a member who can edit content here: ${unknown.slice(0, 5).join(', ')}`] });
    return wanted;
  }

  private async checkedLocales(organizationId: string, locales: CreateWorkspaceInput['locales']): Promise<Prisma.InputJsonValue | typeof Prisma.DbNull | undefined> {
    if (locales === undefined) return undefined;
    if (locales === null) return Prisma.DbNull;
    const settings = await localizationService.getLocaleSettings(organizationId);
    const known = new Set(settings.locales);
    const unknown = locales.locales.filter((l) => !known.has(l));
    if (unknown.length) throw ApiError.validationError({ locales: [`Not a locale of this environment: ${unknown.join(', ')}`] });
    if (!locales.locales.includes(locales.default_locale)) throw ApiError.validationError({ locales: ['The default locale must be one of the locales'] });
    return { locales: [...new Set(locales.locales)], default_locale: locales.default_locale };
  }

  async createWorkspace(organizationId: string, input: CreateWorkspaceInput) {
    const maintainers = await this.checkedMaintainers(organizationId, input.maintainers);
    const locales = await this.checkedLocales(organizationId, input.locales);
    try {
      const row = await prisma.docWorkspace.create({
        data: { organizationId, key: input.key, name: input.name, ...(maintainers && { maintainers }), ...(locales !== undefined && { locales }), ...(input.url_pattern && { urlPattern: input.url_pattern }) },
        include: { versions: true },
      });
      return workspaceView(row, true);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw ApiError.alreadyExists('Documentation workspace', 'key', input.key);
      throw error;
    }
  }

  async updateWorkspace(organizationId: string, key: string, input: UpdateWorkspaceInput) {
    const w = await this.workspace(organizationId, key);
    const maintainers = await this.checkedMaintainers(organizationId, input.maintainers);
    const locales = await this.checkedLocales(organizationId, input.locales);
    const row = await prisma.docWorkspace.update({
      where: { id: w.id },
      data: { ...(input.name !== undefined && { name: input.name }), ...(maintainers && { maintainers }), ...(locales !== undefined && { locales }), ...(input.url_pattern && { urlPattern: input.url_pattern }) },
      include: { versions: true },
    });
    return workspaceView(row, true);
  }

  /** Only an empty workspace: its versions and their pages are deleted version by version, on purpose */
  async deleteWorkspace(organizationId: string, key: string): Promise<void> {
    const w = await this.workspace(organizationId, key);
    if (w.versions.length) throw conflict(`This workspace has ${w.versions.length} version${w.versions.length === 1 ? '' : 's'}. Delete them first.`);
    await prisma.docWorkspace.delete({ where: { id: w.id } });
  }

  // -------------------------------------------------------------------------------------------------------------
  // Reading a version's pages without their text

  /** The pages of a version, as rows without content */
  private async lightRows(organizationId: string, versionId: string, where: Prisma.PageWhereInput = {}, db: Db = prisma): Promise<LightRow[]> {
    const rows = await db.page.findMany({ where: { ...where, organizationId, docVersionId: versionId, deletedAt: null }, select: LIGHT });
    return rows.map((r) => ({ ...r, docSlug: r.docSlug ?? '' }));
  }

  /**
   * For each page, the one version of its text to show: the newest in the first of `locales` it has (published
   * text only, unless drafts are wanted). Title and summary only: a tree needs no bodies, and a page's history
   * is never read to draw one.
   */
  private async shown(pageIds: string[], locales: string[], drafts: boolean, anyLocale = false, db: Db = prisma): Promise<Map<string, Shown>> {
    const out = new Map<string, Shown>();
    if (!pageIds.length) return out;
    const rows = await db.$queryRaw<Array<Shown & { pageId: string }>>`
      SELECT DISTINCT ON (pv."pageId") pv."pageId", pv."id", pv."locale", pv."title", pv."isDraft", pv."versionNumber", pv."fields"->>'summary' AS "summary"
      FROM "PageVersion" pv
      WHERE pv."pageId" = ANY(${pageIds}::text[])
        ${anyLocale ? Prisma.empty : Prisma.sql`AND pv."locale" = ANY(${locales}::text[])`}
        ${drafts ? Prisma.empty : Prisma.sql`AND pv."isDraft" = false`}
      ORDER BY pv."pageId", COALESCE(array_position(${locales}::text[], pv."locale"), 1000), pv."versionNumber" DESC`;
    for (const { pageId, ...row } of rows) out.set(pageId, row);
    return out;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Versions

  /** Holds the workspace for the rest of the transaction: versions and the tree change one at a time */
  private async lock(tx: Prisma.TransactionClient, workspaceId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "DocWorkspace" WHERE id = ${workspaceId} FOR UPDATE`;
  }

  /**
   * A new version, as a draft, with a copy of the source's pages as drafts. All or nothing.
   */
  async createVersion(organizationId: string, key: string, input: CreateVersionInput) {
    const w = await this.workspace(organizationId, key);
    const copied: string[] = [];
    let created: DocVersion;
    let fromLabel: string | null = null;
    try {
      created = await prisma.$transaction(
        async (tx) => {
          // Under the lock: the source cannot be deleted, nor the latest switched, while it is copied
          await this.lock(tx, w.id);
          const versions = await tx.docVersion.findMany({ where: { workspaceId: w.id } });
          if (versions.some((v) => v.label.toLowerCase() === input.label.toLowerCase())) throw ApiError.alreadyExists('Version', 'label', input.label);
          const from =
            input.copy_from === null
              ? null
              : input.copy_from === undefined || input.copy_from === 'latest'
                ? (versions.find((v) => v.isLatest) ?? null)
                : (versions.find((v) => v.label === input.copy_from) ?? null);
          if (input.copy_from && input.copy_from !== 'latest' && !from) throw ApiError.validationError({ copy_from: [`This workspace has no version "${input.copy_from}"`] });
          fromLabel = from?.label ?? null;

          const version = await tx.docVersion.create({ data: { workspaceId: w.id, label: input.label, status: 'DRAFT' } });
          if (!from) return version;
          const source = await this.lightRows(organizationId, from.id, {}, tx);
          if (source.length > MAX_DOC_PAGES) throw conflict(`A version holds at most ${MAX_DOC_PAGES.toLocaleString('en-US')} pages.`);
          // The newest text of each locale of each page, and nothing older
          const newest = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT DISTINCT ON (pv."pageId", pv."locale") pv."id"
            FROM "PageVersion" pv
            WHERE pv."pageId" = ANY(${source.map((p) => p.id)}::text[])
            ORDER BY pv."pageId", pv."locale", pv."versionNumber" DESC`;
          const texts = new Map<string, PageVersion[]>();
          for (let at = 0; at < newest.length; at += 500) {
            for (const v of await tx.pageVersion.findMany({ where: { id: { in: newest.slice(at, at + 500).map((r) => r.id) } } })) {
              texts.set(v.pageId, [...(texts.get(v.pageId) ?? []), v]);
            }
          }
          // Parents first, so that each copy knows its parent's new id. (A page the tree does not reach is not copied.)
          const newId = new Map<string, string>();
          for (const { row } of placePages(source).flat) {
            const copy = await tx.page.create({
              data: {
                organizationId,
                slug: generatedPageSlug(version.id, row.docSlug),
                status: 'DRAFT',
                accessMode: row.accessMode,
                accessTags: row.accessTags,
                docVersionId: version.id,
                docSlug: row.docSlug,
                docParentId: row.docParentId ? (newId.get(row.docParentId) ?? null) : null,
                docOrder: row.docOrder,
                versions: {
                  create: (texts.get(row.id) ?? []).map((v) => ({ locale: v.locale, versionNumber: 1, status: 'DRAFT' as const, isDraft: true, title: v.title, fields: (v.fields ?? {}), ...(v.seo !== null && { seo: v.seo }) })),
                },
              },
            });
            newId.set(row.id, copy.id);
            copied.push(row.docSlug);
          }
          return version;
        },
        { timeout: 120_000, maxWait: 20_000 }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw ApiError.alreadyExists('Version', 'label', input.label);
      throw error;
    }
    // A copied page is a draft that was made: say so, as for any created draft (webhooks, share cards)
    for (let at = 0; at < copied.length; at += 25) {
      await Promise.all(copied.slice(at, at + 25).map((docSlug) => emitContentEvent(organizationId, 'page', { action: 'created', status: 'draft' }, { slug: generatedPageSlug(created.id, docSlug), page_type: '*' })));
    }
    return { version: versionView(created), copied: copied.length, copied_from: fromLabel };
  }

  /**
   * Makes a published version the latest. One transaction under a lock on the workspace row, and a partial
   * unique index behind it: two people doing this at once end with one latest, never two and never none.
   */
  async makeLatest(organizationId: string, key: string, label: string) {
    const { workspace } = await this.version(organizationId, key, label);
    await prisma.$transaction(async (tx) => {
      await this.lock(tx, workspace.id);
      const v = await tx.docVersion.findUnique({ where: { workspaceId_label: { workspaceId: workspace.id, label } } });
      if (!v) throw ApiError.notFound('Version');
      if (v.status !== 'PUBLISHED') throw conflict('Only a published version can be the latest. Publish it first.');
      if (v.isLatest) return;
      await tx.docVersion.updateMany({ where: { workspaceId: workspace.id, isLatest: true }, data: { isLatest: false } });
      await tx.docVersion.update({ where: { id: v.id }, data: { isLatest: true } });
    });
    return this.getWorkspace(organizationId, key);
  }

  async updateVersion(organizationId: string, key: string, label: string, input: UpdateVersionInput) {
    const { workspace } = await this.version(organizationId, key, label);
    try {
      await prisma.$transaction(async (tx) => {
        await this.lock(tx, workspace.id);
        const versions = await tx.docVersion.findMany({ where: { workspaceId: workspace.id } });
        const v = versions.find((x) => x.label === label);
        if (!v) throw ApiError.notFound('Version');
        const data: Prisma.DocVersionUpdateInput = {};
        if (input.label !== undefined && input.label !== v.label) {
          // As on create: two labels that differ only in case would be one address to most people
          if (versions.some((x) => x.id !== v.id && x.label.toLowerCase() === input.label!.toLowerCase())) throw ApiError.alreadyExists('Version', 'label', input.label);
          data.label = input.label;
        }
        if (input.indexable !== undefined) data.indexable = input.indexable;
        if (input.status !== undefined && input.status.toUpperCase() !== v.status) {
          if (v.isLatest) throw conflict('This is the latest version. Make another version the latest before you archive it or set it back to draft.');
          data.status = input.status.toUpperCase() as DocVersion['status'];
          if (input.status === 'published') {
            if (!v.publishedAt) data.publishedAt = new Date();
            // The first version to be published is the latest: there is always one, once there can be
            if (!versions.some((x) => x.isLatest)) data.isLatest = true;
          }
        }
        await tx.docVersion.update({ where: { id: v.id }, data });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw ApiError.alreadyExists('Version', 'label', input.label ?? label);
      throw error;
    }
    return this.getWorkspace(organizationId, key);
  }

  /**
   * A draft version only. Its pages go to the trash, like any deleted page, and lose their place. One
   * transaction under the workspace lock: the version cannot be published, made the latest or copied meanwhile,
   * and a page added at that moment either goes with it or is refused (its version is gone).
   */
  async deleteVersion(organizationId: string, key: string, label: string): Promise<{ pages: number }> {
    const { workspace } = await this.version(organizationId, key, label);
    const trashed = await prisma.$transaction(async (tx) => {
      await this.lock(tx, workspace.id);
      const version = await tx.docVersion.findUnique({ where: { workspaceId_label: { workspaceId: workspace.id, label } } });
      if (!version) throw ApiError.notFound('Version');
      if (version.isLatest) throw conflict('This is the latest version. Make another version the latest first.');
      if (version.status !== 'DRAFT') throw conflict('Only a draft version can be deleted. Archive a published one instead, or set it back to draft first.');
      const live = await tx.page.findMany({ where: { organizationId, docVersionId: version.id, deletedAt: null }, select: { slug: true } });
      // Every page of it, those already in the trash too: in the trash, and of no version
      await tx.page.updateMany({ where: { organizationId, docVersionId: version.id, deletedAt: null }, data: { deletedAt: new Date(), status: 'DRAFT' } });
      await tx.page.updateMany({ where: { organizationId, docVersionId: version.id }, data: { docVersionId: null, docSlug: null, docParentId: null } });
      await tx.docVersion.delete({ where: { id: version.id } });
      return live;
    });
    for (let at = 0; at < trashed.length; at += 25) {
      await Promise.all(trashed.slice(at, at + 25).map((row) => emitContentEvent(organizationId, 'page', { action: 'deleted', status: 'draft' }, { slug: row.slug, page_type: '*' })));
    }
    return { pages: trashed.length };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pages

  /** Every page of a version, drafts too, with the ids the id-based routes take (notes, workflow, history) */
  async adminPages(organizationId: string, key: string, label: string) {
    const { workspace, version } = await this.version(organizationId, key, label);
    const { defaultLocale } = await this.locales(organizationId, workspace);
    const rows = await this.lightRows(organizationId, version.id);
    // The newest text in the default locale; of a page that has none there, its newest in any
    const texts = await this.shown(rows.map((r) => r.id), [defaultLocale], true, true);
    const { flat, byId } = placePages(rows);
    return {
      version: versionView(version),
      /** Pages the tree does not reach (it cannot happen through these routes): counted, so that they are not silently lost */
      unplaced: rows.length - flat.length,
      pages: flat.map((p) => {
        const text = texts.get(p.row.id);
        return {
          id: p.row.id,
          slug: p.row.docSlug,
          /** The slug the page editor and the page routes use */
          page_slug: p.row.slug,
          path: p.path,
          parent: p.row.docParentId ? (byId.get(p.row.docParentId)?.row.docSlug ?? null) : null,
          order: p.row.docOrder,
          depth: p.depth,
          title: text?.title ?? p.row.docSlug,
          status: p.row.status === 'PUBLISHED' ? 'published' : 'draft',
          has_unpublished_changes: p.row.status === 'PUBLISHED' && text?.isDraft === true,
          /** The newest version of its text in the default locale: the `base_version` of a save (spec 076) */
          text_version: text?.versionNumber ?? 0,
          access: accessOf(p.row),
          updated: p.row.updatedAt.toISOString(),
        };
      }),
    };
  }

  private async onePage(organizationId: string, key: string, label: string, docSlug: string) {
    const found = (await this.adminPages(organizationId, key, label)).pages.find((p) => p.slug === docSlug);
    if (!found) throw ApiError.notFound('Doc page');
    return found;
  }

  /** The locales a workspace's pages are written in, and the one a write without a locale means */
  private async locales(organizationId: string, workspace: DocWorkspace): Promise<{ locales: string[]; defaultLocale: string }> {
    const own = workspace.locales as { locales: string[]; default_locale: string } | null;
    const settings = await localizationService.getLocaleSettings(organizationId);
    return own ? { locales: own.locales, defaultLocale: own.default_locale } : { locales: settings.locales, defaultLocale: settings.default_locale };
  }

  private async writeLocale(organizationId: string, workspace: DocWorkspace, wanted: string | undefined): Promise<string> {
    const { locales, defaultLocale } = await this.locales(organizationId, workspace);
    if (wanted === undefined) return defaultLocale;
    if (!locales.includes(wanted)) throw ApiError.validationError({ locale: [`Not a locale of this documentation: ${wanted}. It has ${locales.join(', ')}.`] });
    return wanted;
  }

  /**
   * The id of the parent a page may have: in the same version, not the page itself or anything under it, and
   * not so deep that the page (with what is under it, when it is being moved) would pass the limit.
   */
  private parentIn(rows: LightRow[], parent: string | null, moving?: { id: string }): string | null {
    const byId = new Map(rows.map((r) => [r.id, r]));
    // How many levels the moved page brings with it
    const height = (id: string, seen = new Set<string>()): number => {
      if (seen.has(id)) return 1;
      seen.add(id);
      return 1 + Math.max(0, ...rows.filter((r) => r.docParentId === id).map((r) => height(r.id, seen)));
    };
    const bringing = moving ? height(moving.id) : 1;
    if (parent === null) return null;
    const target = rows.find((r) => r.docSlug === parent);
    if (!target) throw ApiError.validationError({ parent: [`This version has no page "${parent}"`] });
    let above = 0;
    const seen = new Set<string>();
    for (let at: LightRow | undefined = target; at && !seen.has(at.id); at = at.docParentId ? byId.get(at.docParentId) : undefined) {
      seen.add(at.id);
      if (moving && at.id === moving.id) throw ApiError.validationError({ parent: ['A page cannot be put under itself or under a page below it'] });
      above++;
    }
    if (above + bringing > MAX_DOC_DEPTH) throw ApiError.validationError({ parent: [`Pages nest at most ${MAX_DOC_DEPTH} deep`] });
    return target.id;
  }

  private writable(version: DocVersion): void {
    if (version.status === 'ARCHIVED') throw conflict('This version is archived. Set it back to draft to change its pages.');
  }

  async createPage(organizationId: string, key: string, label: string, input: CreateDocPageInput) {
    const { workspace, version } = await this.version(organizationId, key, label);
    this.writable(version);
    const locale = await this.writeLocale(organizationId, workspace, input.locale);
    const rows = await this.lightRows(organizationId, version.id);
    if (rows.some((r) => r.docSlug === input.slug)) throw ApiError.alreadyExists('Doc page', 'slug', input.slug);
    if (rows.length >= MAX_DOC_PAGES) throw conflict(`A version holds at most ${MAX_DOC_PAGES.toLocaleString('en-US')} pages.`);
    const parent = this.parentIn(rows, input.parent ?? null);
    const order = input.order ?? Math.max(-1, ...rows.filter((r) => r.docParentId === parent).map((r) => r.docOrder)) + 1;

    // A trashed page of this name in this version gives its place up to the new one
    await prisma.page.updateMany({ where: { organizationId, docVersionId: version.id, docSlug: input.slug, deletedAt: { not: null } }, data: { docVersionId: null, docSlug: null, docParentId: null } });
    // The content goes through the page service, like any page (its checks, its hooks), and the page is a doc
    // page from the write that makes it
    const slug = generatedPageSlug(version.id, input.slug);
    try {
      await pages.create(
        organizationId,
        {
          page_type: null,
          slug,
          status: input.status,
          locale,
          fields: { title: input.title, body: input.body, ...(input.summary !== undefined && { summary: input.summary }) },
          ...(input.seo && { seo: input.seo }),
          ...(input.access && { access: input.access }),
        },
        { docVersionId: version.id, docSlug: input.slug, docParentId: parent, docOrder: order }
      );
    } catch (error) {
      // The version was deleted, or the parent was, between the checks and the write
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw ApiError.notFound('Version');
      if (error instanceof ApiError && error.status === 409) throw ApiError.alreadyExists('Doc page', 'slug', input.slug);
      throw error;
    }
    await emitContentEvent(organizationId, 'page', { action: 'created', status: input.status }, { slug, page_type: '*' });
    return this.onePage(organizationId, key, label, input.slug);
  }

  async updatePage(organizationId: string, key: string, label: string, docSlug: string, input: UpdateDocPageInput) {
    const { workspace, version } = await this.version(organizationId, key, label);
    this.writable(version);
    const page = await prisma.page.findFirst({ where: { organizationId, docVersionId: version.id, docSlug, deletedAt: null } });
    if (!page) throw ApiError.notFound('Doc page');
    const renamed = input.slug && input.slug !== docSlug ? input.slug : null;
    const placing = renamed !== null || input.parent !== undefined || input.order !== undefined;
    // Checked before anything is written; checked again, under the lock, when it is
    if (placing) {
      const rows = await this.lightRows(organizationId, version.id);
      if (renamed && rows.some((r) => r.docSlug === renamed)) throw ApiError.alreadyExists('Doc page', 'slug', renamed);
      if (input.parent !== undefined) this.parentIn(rows, input.parent, { id: page.id });
    }

    const fields = { ...(input.title !== undefined && { title: input.title }), ...(input.body !== undefined && { body: input.body }), ...(input.summary !== undefined && { summary: input.summary }) };
    const hasFields = Object.keys(fields).length > 0;
    if (hasFields || input.status !== undefined || input.seo !== undefined || input.access !== undefined) {
      const locale = await this.writeLocale(organizationId, workspace, input.locale);
      // Without text there is nothing to publish in a locale the page has not been written in
      if (!hasFields && !(await prisma.pageVersion.findFirst({ where: { pageId: page.id, locale }, select: { id: true } }))) {
        throw ApiError.validationError({ locale: [`This page has no text in ${locale} yet`] });
      }
      await pages.update(organizationId, '*', page.slug, {
        locale,
        // Spec 076: a save from an older version than the newest is refused
        ...(input.base_version !== undefined && { base_version: input.base_version }),
        ...(hasFields && { fields }),
        ...(input.status !== undefined && { status: input.status }),
        ...(input.seo && { seo: input.seo }),
        ...(input.access && { access: input.access }),
      });
    }

    // Its place in the tree and its name are the docs' own. A rename changes the generated page slug with it,
    // directly: a doc page has no address of its own as a page, so there is nothing to redirect from.
    if (placing) {
      try {
        await prisma.$transaction(async (tx) => {
          await this.lock(tx, workspace.id);
          const rows = await this.lightRows(organizationId, version.id, {}, tx);
          if (!rows.some((r) => r.id === page.id)) throw ApiError.notFound('Doc page');
          if (renamed && rows.some((r) => r.docSlug === renamed)) throw ApiError.alreadyExists('Doc page', 'slug', renamed);
          const parent = input.parent !== undefined ? this.parentIn(rows, input.parent, { id: page.id }) : undefined;
          if (renamed) {
            // A page of that name in the trash gives the name up
            await tx.page.updateMany({ where: { organizationId, docVersionId: version.id, docSlug: renamed, deletedAt: { not: null } }, data: { docVersionId: null, docSlug: null, docParentId: null } });
            for (const old of await tx.page.findMany({ where: { organizationId, slug: generatedPageSlug(version.id, renamed), deletedAt: { not: null } }, select: { id: true } })) {
              await tx.page.update({ where: { id: old.id }, data: { slug: releasedSlug(generatedPageSlug(version.id, renamed), old.id) } });
            }
          }
          await tx.page.update({
            where: { id: page.id },
            data: { ...(renamed && { docSlug: renamed, slug: generatedPageSlug(version.id, renamed) }), ...(parent !== undefined && { docParentId: parent }), ...(input.order !== undefined && { docOrder: input.order }), updatedAt: new Date() },
          });
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw ApiError.alreadyExists('Doc page', 'slug', renamed ?? docSlug);
        throw error;
      }
    }
    const slug = renamed ? generatedPageSlug(version.id, renamed) : page.slug;
    const before = page.status === 'PUBLISHED' ? 'published' : 'draft';
    await emitContentEvent(organizationId, 'page', { action: 'updated', status: input.status ?? before, previousStatus: before }, { slug, page_type: '*' });
    return this.onePage(organizationId, key, label, renamed ?? docSlug);
  }

  /** To the trash, like any page. The pages under it move up to where it was. */
  async deletePage(organizationId: string, key: string, label: string, docSlug: string): Promise<void> {
    const { version } = await this.version(organizationId, key, label);
    this.writable(version);
    const page = await prisma.page.findFirst({ where: { organizationId, docVersionId: version.id, docSlug, deletedAt: null } });
    if (!page) throw ApiError.notFound('Doc page');
    // (The page service moves the pages under it up)
    await pages.delete(organizationId, '*', page.slug);
    await emitContentEvent(organizationId, 'page', { action: 'deleted', status: 'draft' }, { slug: page.slug, page_type: '*' });
  }

  /** The two-stage review, as a definition of the existing workflow engine. Installing it twice changes nothing. */
  async installReviewWorkflow(organizationId: string): Promise<{ installed: boolean; workflow: { id: string; name: string } }> {
    const existing = (await workflowService.listWorkflows(organizationId)).find((w) => w.name === REVIEW_WORKFLOW_NAME);
    if (existing) return { installed: false, workflow: { id: existing.id, name: existing.name } };
    const made = await workflowService.createWorkflow(organizationId, {
      name: REVIEW_WORKFLOW_NAME,
      description: 'Two stages for documentation: is it clear and complete, then is it right.',
      content_types: ['page'],
      is_default: false,
      stages: [
        { id: 'content', name: 'Content review', order: 1, assignable_roles: ['EDITOR', 'ADMIN', 'OWNER'], actions: [{ action: 'approve' }, { action: 'request_changes', require_comment: true }] },
        { id: 'technical', name: 'Technical review', order: 2, assignable_roles: ['ADMIN', 'OWNER'], actions: [{ action: 'approve' }, { action: 'request_changes', next_stage_id: 'content', require_comment: true }, { action: 'reject', require_comment: true }], is_final: true },
      ],
    } as never);
    return { installed: true, workflow: { id: made.id, name: made.name } };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Delivery

  async workspaces(organizationId: string, preview: boolean) {
    const rows = await prisma.docWorkspace.findMany({ where: { organizationId }, include: { versions: true }, orderBy: { name: 'asc' } });
    return rows
      .map((w) => {
        const view = workspaceView(w, false);
        // An editor's read shows the drafts in the making too; an archived version is on no site
        return preview ? { ...view, versions: w.versions.filter((v) => v.status !== 'ARCHIVED').sort(byNewest).map(versionView) } : view;
      })
      .filter((w) => preview || w.versions.length > 0);
  }

  /** The version a delivery read names: a label, or `latest`. Drafts only for a preview read; archived never. */
  private async delivered(organizationId: string, key: string, ref: string, preview: boolean) {
    const workspace = await prisma.docWorkspace.findUnique({ where: { organizationId_key: { organizationId, key } }, include: { versions: true } });
    if (!workspace) throw ApiError.notFound('Documentation');
    const version = ref === 'latest' ? workspace.versions.find((v) => v.isLatest) : workspace.versions.find((v) => v.label === ref);
    if (!version || version.status === 'ARCHIVED' || (version.status === 'DRAFT' && !preview)) throw ApiError.notFound('Documentation');
    return { workspace, version, latest: workspace.versions.find((v) => v.isLatest && v.status === 'PUBLISHED') ?? null };
  }

  async workspaceDelivered(organizationId: string, key: string, preview: boolean) {
    const found = (await this.workspaces(organizationId, preview)).find((w) => w.key === key);
    if (!found) throw ApiError.notFound('Documentation');
    return found;
  }

  /** The locale a read is in, and the one it falls back to */
  private async readLocales(organizationId: string, workspace: DocWorkspace, wanted: string | undefined) {
    const { defaultLocale } = await this.locales(organizationId, workspace);
    return { locale: wanted ?? defaultLocale, defaultLocale };
  }

  /** The pages of a version this read may show, placed, each with the title and summary to show */
  private async readable(organizationId: string, versionId: string, locale: string, defaultLocale: string, preview: boolean) {
    const rows = await this.lightRows(organizationId, versionId, visibleTo<Prisma.PageWhereInput>({ ...(!preview && { status: 'PUBLISHED' as const }) }, preview));
    const texts = await this.shown(rows.map((r) => r.id), [...new Set([locale, defaultLocale])], preview);
    return placePages(rows.flatMap((row) => (texts.has(row.id) ? [{ ...row, shown: texts.get(row.id)! }] : [])));
  }

  async tree(organizationId: string, key: string, ref: string, options: { locale?: string | undefined; preview: boolean }) {
    const { workspace, version } = await this.delivered(organizationId, key, ref, options.preview);
    const { locale, defaultLocale } = await this.readLocales(organizationId, workspace, options.locale);
    const { roots } = await this.readable(organizationId, version.id, locale, defaultLocale, options.preview);
    const node = (p: Placed<LightRow & { shown: Shown }>): DocTreeNode => ({ slug: p.row.docSlug, path: p.path, title: p.row.shown.title, summary: p.row.shown.summary || null, children: p.children.map(node) });
    return { workspace: { key: workspace.key, name: workspace.name }, version: versionView(version), locale, pages: roots.map(node) };
  }

  async page(organizationId: string, key: string, ref: string, path: string[], options: { locale?: string | undefined; preview: boolean; seo: boolean }) {
    const { workspace, version, latest } = await this.delivered(organizationId, key, ref, options.preview);
    const { locale, defaultLocale } = await this.readLocales(organizationId, workspace, options.locale);
    const { flat } = await this.readable(organizationId, version.id, locale, defaultLocale, options.preview);
    const wanted = path.join('/');
    const index = flat.findIndex((p) => p.path === wanted);
    // Not there, not for this reader, or the path names the wrong parents: all the same answer
    if (index === -1) throw ApiError.notFound('Documentation page');
    const found = flat[index]!;
    // Only now the text, and only of this page
    const [row, text] = await Promise.all([prisma.page.findUnique({ where: { id: found.row.id } }), prisma.pageVersion.findUnique({ where: { id: found.row.shown.id } })]);
    if (!row || !text) throw ApiError.notFound('Documentation page');
    const fields = await hideRestrictedReferencesIn(organizationId, (text.fields ?? {}) as Record<string, unknown>, null, options.preview);
    const link = (p: (typeof flat)[number] | undefined) => (p ? { title: p.row.shown.title, path: p.path } : null);
    const byPath = new Map(flat.map((p) => [p.path, p]));

    // The same page in the latest version, when this is not it and the latest has a page at this path that
    // anyone may read
    let latestPath: string | null = null;
    if (latest && latest.id !== version.id) {
      const there = await this.readable(organizationId, latest.id, locale, defaultLocale, false);
      if (there.flat.some((p) => p.path === wanted)) latestPath = wanted;
    }

    const response: Record<string, unknown> = {
      slug: row.docSlug,
      path: found.path,
      title: text.title,
      status: row.status === 'PUBLISHED' ? 'published' : 'draft',
      published: row.publishedAt?.toISOString() ?? null,
      updated: row.updatedAt.toISOString(),
      access: accessOf(row),
      locale: text.locale,
      ...(text.locale !== locale && { locale_fallback: true, requested_locale: locale }),
      fields,
      breadcrumbs: found.segments.map((_s, i) => link(byPath.get(found.segments.slice(0, i + 1).join('/')))),
      previous: link(flat[index - 1]),
      next: link(flat[index + 1]),
      workspace: { key: workspace.key, name: workspace.name },
      version: versionView(version),
      latest: latest ? { label: latest.label, path: latestPath } : null,
      ...(options.preview && { id: row.id, page_slug: row.slug, has_unpublished_changes: row.status === 'PUBLISHED' && text.isDraft, ...textFacts(text) }),
    };

    if (options.seo) {
      const seoCtx = await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, [[text]]), organizationId, 'page', [row.id], options.preview);
      const locales = (await localesById(seoCtx, 'page', [row.id], options.preview)).get(row.id) ?? [text.locale];
      const subject = pageSubject({ ...row, pageType: null }, text);
      const indexed = version.status === 'PUBLISHED' && (version.isLatest || version.indexable);
      subject.type = { ...(subject.type ?? {}), url_pattern: docUrlPath(workspace.urlPattern, workspace.key, version.label, found.path) };
      subject.item.noindex = !indexed;
      // A version open to search engines in its own right is its own canonical
      subject.item.canonical_path = latest && latestPath && !version.indexable ? docUrlPath(workspace.urlPattern, workspace.key, latest.label, latestPath) : null;
      response.seo = resolveSubject(seoCtx, subject, text.locale, locales);
      response.seo_fields = subject.seo;
    }
    return response;
  }
}

export const docsService = new DocsService();
