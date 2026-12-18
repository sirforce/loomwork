/**
 * Import mode `update_media`: refresh media that already exist in an environment from a package, and nothing else.
 *
 * Media are matched by file name. When the package's file differs from the stored one, the new file is uploaded
 * under a new key (so caches never serve the old bytes), the media item gets the new URL, size, dimensions,
 * metadata and credits, and every reference to the old URL is rewritten in place: page, post and collection item
 * versions (fields, SEO, bodies, featured images, all locales and versions), author photos and site settings. No
 * content is created, no versions are added, nothing is deleted; the old files stay in storage (orders, backups and
 * caches may still point at them). When only the credits differ, they are updated and the URL is kept. Media that
 * aren't in the environment are skipped with a warning. Sites are told to revalidate through the usual content
 * webhooks.
 *
 * Optional text replacements (`replaceText`, each `from` at least 8 characters) are applied the same way, in place,
 * to every version, author bio and the site settings: for alt text and captions that described the old file.
 *
 * It exists to swap sample photos on live demo sites without re-importing their content (spec 050).
 */
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type Media } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver } from '../../shared/storage/index.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { creditsFromPackage } from '../media/media-credits.js';
import { prepareMediaBuffer, objectHeadersFor } from '../media/content-type.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import { emptyCounts, type ImportReport, type LoomworkPackage, type PackageMedia } from './package.types.js';

type Tx = Prisma.TransactionClient;

/**
 * Replace every occurrence of each key with its value, in any string, recursively. One pass, longest key first: a
 * text that contains another key is replaced whole, and replaced text is never replaced again.
 */
export function replaceUrls<T>(value: T, urlMap: Map<string, string>): T {
  if (urlMap.size === 0) return value;
  // Ignore empty or single-character keys: they would match almost every string
  const keys = [...urlMap.keys()].filter((k) => k.length > 1).sort((a, b) => b.length - a.length);
  if (keys.length === 0) return value;
  const pattern = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(pattern, (m) => urlMap.get(m) ?? m);
    if (Array.isArray(v)) return v.map(rewrite);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
    return v;
  };
  return rewrite(value) as T;
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const jsonValue = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));

interface Plan {
  row: Media;
  m: PackageMedia;
  body: Buffer;
  /** New file: upload it and move every reference to the new URL */
  replaceFile: boolean;
}

/** Credit, licence and metadata columns of a media item from its package entry. */
function details(m: PackageMedia) {
  return {
    mimeType: m.mime_type,
    width: m.width,
    height: m.height,
    duration: m.duration,
    metadata: jsonValue(m.metadata),
    ...creditsFromPackage(m as unknown as Record<string, unknown>),
  };
}

function detailsDiffer(row: Media, m: PackageMedia): boolean {
  const next = { ...details(m), metadata: m.metadata ?? null };
  return (
    row.mimeType !== next.mimeType ||
    row.width !== next.width ||
    row.height !== next.height ||
    row.duration !== next.duration ||
    !sameJson(row.metadata, next.metadata) ||
    row.credit !== next.credit ||
    row.creator !== next.creator ||
    row.creatorUrl !== next.creatorUrl ||
    row.license !== next.license ||
    row.licenseUrl !== next.licenseUrl ||
    row.acquireLicensePage !== next.acquireLicensePage
  );
}

export interface TextReplacement {
  from: string;
  to: string;
}

export const MIN_REPLACE_TEXT = 8;

export async function updateMediaFromPackage(
  organizationId: string,
  pkg: LoomworkPackage,
  dryRun: boolean,
  replaceText: TextReplacement[] = []
): Promise<ImportReport> {
  for (const r of replaceText) {
    if (typeof r.from !== 'string' || typeof r.to !== 'string' || r.from.length < MIN_REPLACE_TEXT) {
      throw ApiError.validationError({ replace_text: [`Each replacement needs "from" (at least ${MIN_REPLACE_TEXT} characters) and "to"`] });
    }
  }
  const report: ImportReport = {
    dry_run: dryRun,
    mode: 'update_media',
    created: emptyCounts(),
    updated: emptyCounts(),
    skipped: emptyCounts(),
    deleted: emptyCounts(),
    warnings: [],
  };
  const driver = getStorageDriver();
  if (!driver) throw ApiError.internal('Storage is not configured; cannot update media files');

  const rows = await prisma.media.findMany({ where: { organizationId, deletedAt: null } });
  const byName = new Map<string, Media[]>();
  for (const r of rows) byName.set(r.filename, [...(byName.get(r.filename) ?? []), r]);

  // --- Decide what changes ------------------------------------------------------------
  const plans: Plan[] = [];
  for (const m of pkg.media ?? []) {
    const matches = byName.get(m.filename) ?? [];
    if (!m.data) {
      report.skipped.media += Math.max(matches.length, 1);
      report.warnings.push(`Media "${m.filename}" has no file in the package; skipped`);
      continue;
    }
    if (!matches.length) {
      report.skipped.media++;
      report.warnings.push(`Media "${m.filename}" is not in this environment; not created (update_media only updates existing media)`);
      continue;
    }
    const body = Buffer.from(m.data, 'base64');
    const prepared = prepareMediaBuffer(m.filename, body);
    if (!prepared.ok) {
      throw ApiError.validationError({ package: [`Media "${m.filename}": ${prepared.error.message}`] });
    }
    const mimeType = prepared.value.mimeType;
    const hash = sha256(body);
    for (const row of matches) {
      let same = false;
      if (row.size === body.length) {
        try {
          same = sha256(await driver.get(row.storageKey)) === hash;
        } catch {
          same = false; // unreadable: upload the package's file
        }
      }
      const media = { ...m, mime_type: mimeType, size: body.length };
      if (!same) plans.push({ row, m: media, body, replaceFile: true });
      else if (detailsDiffer(row, media)) plans.push({ row, m: media, body, replaceFile: false });
      else report.skipped.media++;
    }
  }

  // --- Upload new files (outside the transaction: storage is not transactional) ----------
  const urlMap = new Map<string, string>();
  const uploads = new Map<string, { url: string; storageKey: string }>(); // one upload per package file
  for (const p of plans.filter((x) => x.replaceFile)) {
    let up = uploads.get(p.m.filename);
    if (!up) {
      const storageKey = `${organizationId}/imported/${randomUUID()}-${p.m.filename.replace(/[^\w.-]+/g, '_')}`;
      if (!dryRun) {
        await driver.ensureReady();
        const headers = objectHeadersFor(p.m.mime_type);
        await driver.put(storageKey, p.body, p.m.mime_type, {
          ...(headers.contentDisposition && { contentDisposition: headers.contentDisposition }),
          ...(headers.contentSecurityPolicy && { contentSecurityPolicy: headers.contentSecurityPolicy }),
          ...(headers.contentTypeOptions && { contentTypeOptions: headers.contentTypeOptions }),
        });
      }
      up = { url: driver.publicUrl(storageKey), storageKey };
      uploads.set(p.m.filename, up);
    }
    urlMap.set(p.row.url, up.url);
  }

  const touched = { pages: new Set<string>(), posts: new Set<string>(), items: new Set<string>() };
  const run = async (tx: Tx) => {
    for (const p of plans) {
      const up = p.replaceFile ? uploads.get(p.m.filename)! : null;
      await tx.media.update({
        where: { id: p.row.id },
        data: { ...details(p.m), ...(up && { url: up.url, storageKey: up.storageKey, size: p.body.length }) },
      });
      report.updated.media++;
    }
    // URLs first, then text; both are plain substring replacements
    for (const r of replaceText) if (r.from !== r.to) urlMap.set(r.from, r.to);
    if (urlMap.size === 0) return;
    const has = (v: unknown) => {
      const s = typeof v === 'string' ? v : JSON.stringify(v ?? null);
      for (const from of urlMap.keys()) if (s.includes(from)) return true;
      return false;
    };

    const pageVersions = await tx.pageVersion.findMany({ where: { page: { organizationId } }, select: { id: true, pageId: true, title: true, fields: true, seo: true } });
    for (const v of pageVersions) {
      if (!has(v.title) && !has(v.fields) && !has(v.seo)) continue;
      await tx.pageVersion.update({
        where: { id: v.id },
        data: { title: replaceUrls(v.title, urlMap), fields: replaceUrls(v.fields, urlMap) as Prisma.InputJsonValue, seo: jsonValue(replaceUrls(v.seo, urlMap)) },
      });
      touched.pages.add(v.pageId);
    }
    const postVersions = await tx.postVersion.findMany({ where: { post: { organizationId } } });
    for (const v of postVersions) {
      const text = { title: v.title, body: v.body, summary: v.summary, featuredImage: v.featuredImage, featuredImageAlt: v.featuredImageAlt, seoTitle: v.seoTitle, seoDescription: v.seoDescription };
      if (!has(text) && !has(v.seo)) continue;
      await tx.postVersion.update({ where: { id: v.id }, data: { ...replaceUrls(text, urlMap), seo: jsonValue(replaceUrls(v.seo, urlMap)) } });
      touched.posts.add(v.postId);
    }
    const itemVersions = await tx.collectionItemVersion.findMany({ where: { collectionItem: { organizationId } }, select: { id: true, collectionItemId: true, fields: true, seo: true } });
    for (const v of itemVersions) {
      if (!has(v.fields) && !has(v.seo)) continue;
      await tx.collectionItemVersion.update({
        where: { id: v.id },
        data: { fields: replaceUrls(v.fields, urlMap) as Prisma.InputJsonValue, seo: jsonValue(replaceUrls(v.seo, urlMap)) },
      });
      touched.items.add(v.collectionItemId);
    }
    for (const a of await tx.author.findMany({ where: { organizationId }, select: { id: true, profileImage: true, bio: true } })) {
      if (!has(a.profileImage) && !has(a.bio)) continue;
      await tx.author.update({ where: { id: a.id }, data: { profileImage: replaceUrls(a.profileImage, urlMap), bio: replaceUrls(a.bio, urlMap) } });
      report.updated.authors++;
    }
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
    if (has(org.settings)) {
      await tx.organization.update({ where: { id: organizationId }, data: { settings: replaceUrls(org.settings, urlMap) as Prisma.InputJsonValue } });
    }
    report.updated.pages = touched.pages.size;
    report.updated.posts = touched.posts.size;
    report.updated.collection_items = touched.items.size;
  };

  if (dryRun) {
    await prisma
      .$transaction(async (tx) => {
        await run(tx);
        throw new DryRunRollback();
      }, { timeout: 120_000 })
      .catch((e) => {
        if (!(e instanceof DryRunRollback)) throw e;
      });
    return report;
  }
  await prisma.$transaction(run, { timeout: 120_000 });
  await notifySites(organizationId, touched);
  return report;
}

class DryRunRollback extends Error {}

/** Content webhooks for what changed, so sites revalidate (failures are logged by emitContentEvent, never thrown). */
async function notifySites(organizationId: string, touched: { pages: Set<string>; posts: Set<string>; items: Set<string> }) {
  const status = (s: string) => (s === 'PUBLISHED' ? 'published' : 'draft') as 'published' | 'draft';
  for (const p of await prisma.page.findMany({ where: { id: { in: [...touched.pages] } }, select: { slug: true, status: true, pageType: { select: { slug: true } } } })) {
    await emitContentEvent(organizationId, 'page', { action: 'updated', status: status(p.status) }, { slug: p.slug, page_type: p.pageType?.slug ?? null });
  }
  for (const p of await prisma.post.findMany({ where: { id: { in: [...touched.posts] } }, select: { slug: true, status: true } })) {
    await emitContentEvent(organizationId, 'post', { action: 'updated', status: status(p.status) }, { slug: p.slug });
  }
  for (const i of await prisma.collectionItem.findMany({ where: { id: { in: [...touched.items] } }, select: { numericId: true, status: true, collection: { select: { key: true } } } })) {
    await emitContentEvent(organizationId, 'collection_item', { action: 'updated', status: status(i.status) }, { collection: i.collection.key, id: i.numericId });
  }
}
