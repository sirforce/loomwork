/**
 * Content actions by id (spec 051). Workflow approval and bulk operations name content by its id, while the
 * content services work by slug or item number. Everything here finds the item **inside the organization** first
 * and then goes through the same service and the same webhook events as the public write routes, so a publish
 * from a workflow is the same publish as one from the editor: versions, redirects and events included.
 *
 * (Both features used to set `status` on the row by id alone, without the organization, versions or events.)
 */
import { assertItemFits } from '../content-model/enforce.js';
import { accessOf } from '../visitor-access/access.js';
import type { ContentType } from '@prisma/client';
import { z } from 'zod';
import type { SeoFieldsInput } from '../seo/seo.schemas.js';
import { storedSeoCopy } from '../seo/seo-write.js';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { PagesService } from '../pages/pages.service.js';
import { PostsService } from '../posts/posts.service.js';
import { CollectionsService } from '../collections/collections.service.js';
import { emitContentEvent, type ContentStatusValue } from '../webhooks/content-events.js';

const pages = new PagesService();
const posts = new PostsService();
const collections = new CollectionsService();

type Log = { error: (...args: unknown[]) => void };

export const CONTENT_TYPES = ['page', 'post', 'collection_item'] as const;
export type ContentTypeName = (typeof CONTENT_TYPES)[number];

const TO_DB: Record<ContentTypeName, ContentType> = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' };
const FROM_DB: Record<ContentType, ContentTypeName> = { PAGE: 'page', POST: 'post', COLLECTION_ITEM: 'collection_item' };

/** `page` | `post` | `collection_item` from a URL or body, or 400. */
export function parseContentType(value: unknown): ContentType {
  if (typeof value === 'string' && value in TO_DB) return TO_DB[value as ContentTypeName];
  throw ApiError.badRequest(`content type must be one of: ${CONTENT_TYPES.join(', ')}`);
}

export const contentTypeName = (type: ContentType): ContentTypeName => FROM_DB[type];

export type LocatedContent =
  | { kind: 'page'; id: string; status: ContentStatusValue; slug: string; pageType: string; locales: string[]; title: string; changedAt: Date | null }
  | { kind: 'post'; id: string; status: ContentStatusValue; slug: string; locales: string[]; title: string; changedAt: Date | null }
  | { kind: 'collection_item'; id: string; status: ContentStatusValue; collectionKey: string; numericId: number; locales: string[]; title: string; changedAt: Date | null };

const status = (s: string): ContentStatusValue => (s === 'PUBLISHED' ? 'published' : 'draft');
const versionsOf = { select: { locale: true, title: true, createdAt: true }, orderBy: { versionNumber: 'desc' as const } };
/** When the newest version, in any language, was saved */
const newest = (rows: { createdAt: Date }[]) => rows.reduce<Date | null>((max, r) => (!max || r.createdAt > max ? r.createdAt : max), null);
const distinct = (rows: { locale: string }[]) => [...new Set(rows.map((r) => r.locale))];

/** The item with this id in this organization (not deleted), or null. Never looks outside the organization. */
export async function locateContent(organizationId: string, type: ContentType, contentId: string): Promise<LocatedContent | null> {
  if (typeof contentId !== 'string' || contentId.length === 0 || contentId.length > 64) return null;
  const where = { id: contentId, organizationId, deletedAt: null };

  if (type === 'PAGE') {
    const page = await prisma.page.findFirst({ where, include: { pageType: { select: { slug: true } }, versions: versionsOf } });
    if (!page) return null;
    return { kind: 'page', id: page.id, status: status(page.status), slug: page.slug, pageType: page.pageType?.slug ?? '*', locales: distinct(page.versions), title: page.versions[0]?.title || page.slug, changedAt: newest(page.versions) };
  }
  if (type === 'POST') {
    const post = await prisma.post.findFirst({ where, include: { versions: versionsOf } });
    if (!post) return null;
    return { kind: 'post', id: post.id, status: status(post.status), slug: post.slug, locales: distinct(post.versions), title: post.versions[0]?.title || post.slug, changedAt: newest(post.versions) };
  }
  const item = await prisma.collectionItem.findFirst({
    where,
    include: { collection: { select: { key: true, name: true } }, versions: { select: { locale: true, fields: true, createdAt: true }, orderBy: { versionNumber: 'desc' } } },
  });
  if (!item) return null;
  const fields = (item.versions[0]?.fields ?? {}) as Record<string, unknown>;
  const title = [fields.title, fields.name].find((v): v is string => typeof v === 'string' && v.length > 0) ?? `${item.collection.name} ${item.numericId}`;
  return { kind: 'collection_item', id: item.id, status: status(item.status), collectionKey: item.collection.key, numericId: item.numericId, locales: distinct(item.versions), title, changedAt: newest(item.versions) };
}

/** As `locateContent`, or 404 with the same body whether the id is unknown or belongs to someone else. */
export async function requireContent(organizationId: string, type: ContentType, contentId: string): Promise<LocatedContent> {
  const found = await locateContent(organizationId, type, contentId);
  if (!found) throw ApiError.notFound('Content');
  return found;
}

function eventData(item: LocatedContent, locale?: string): Record<string, unknown> {
  if (item.kind === 'page') return { slug: item.slug, page_type: item.pageType, ...(locale && { locale }) };
  if (item.kind === 'post') return { slug: item.slug, ...(locale && { locale }) };
  return { collection: item.collectionKey, id: item.numericId };
}

const DB_TYPE = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' } as const;

const wentLive = new WeakMap<object, string[]>();
/**
 * The languages that had already gone on the site when a publish by id stopped (a gate refused a later one).
 * Each language is its own write, so a publish of several can stop halfway; whoever called says what did go live.
 */
export function publishedBefore(error: unknown): string[] {
  return (typeof error === 'object' && error !== null && wentLive.get(error)) || [];
}

async function setStatus(organizationId: string, item: LocatedContent, to: ContentStatusValue, log?: Log): Promise<void> {
  // Each language has its own versions; an item with none yet still changes status once
  const locales = item.locales.length > 0 ? item.locales : [undefined];
  // Spec 079: all of them before the first goes live
  if (to === 'published') await assertItemFits(organizationId, DB_TYPE[item.kind], item.id, 'newest');
  const done: string[] = [];
  try {
    for (const locale of locales) {
      const input = { status: to, ...(locale && { locale }) };
      if (item.kind === 'page') await pages.update(organizationId, item.pageType, item.slug, input);
      else if (item.kind === 'post') await posts.update(organizationId, item.slug, input);
      else await collections.update(organizationId, item.collectionKey, item.numericId, input, 'PATCH');
      if (locale) done.push(locale);
    }
  } catch (error) {
    // Spec 083: what went live before it stopped is on the site: sites are told of it, and the caller can say so
    if (done.length > 0 && typeof error === 'object' && error !== null) {
      wentLive.set(error, done);
      await emitContentEvent(organizationId, item.kind, { action: 'updated', status: to, previousStatus: item.status }, eventData(item, done[0]), log);
    }
    throw error;
  }
  await emitContentEvent(organizationId, item.kind, { action: 'updated', status: to, previousStatus: item.status }, eventData(item, item.locales[0]), log);
}

/** Publish through the content service (new published versions, events). No-op events aside, safe to repeat. */
export async function publishById(organizationId: string, type: ContentType, contentId: string, log?: Log): Promise<LocatedContent> {
  const item = await requireContent(organizationId, type, contentId);
  await setStatus(organizationId, item, 'published', log);
  return item;
}

export async function unpublishById(organizationId: string, type: ContentType, contentId: string, log?: Log): Promise<LocatedContent> {
  const item = await requireContent(organizationId, type, contentId);
  await setStatus(organizationId, item, 'draft', log);
  return item;
}

/** Move to the trash (soft delete), as the delete routes do. */
export async function deleteById(organizationId: string, type: ContentType, contentId: string, log?: Log): Promise<LocatedContent> {
  const item = await requireContent(organizationId, type, contentId);
  if (item.kind === 'page') await pages.delete(organizationId, item.pageType, item.slug);
  else if (item.kind === 'post') await posts.delete(organizationId, item.slug);
  else await collections.delete(organizationId, item.collectionKey, item.numericId);
  await emitContentEvent(organizationId, item.kind, { action: 'deleted' }, eventData(item), log);
  return item;
}

/** A post was changed in place (tags, categories, author): tell webhooks. */
export async function announcePostChange(organizationId: string, item: LocatedContent, log?: Log): Promise<void> {
  await emitContentEvent(organizationId, 'post', { action: 'updated', previousStatus: item.status }, eventData(item), log);
}

// --- Spec 051 follow-up: the remaining bulk actions, each through the content services ---------------------------

const POST_FIELDS = ['title', 'body', 'summary', 'featured_image', 'featured_image_alt', 'seo_title', 'meta_description'] as const;
export const LOCALE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

/** The values a post's fields take: the same limits as the post routes */
const postFieldValues = z
  .object({
    title: z.string().min(1).max(255),
    body: z.string().max(100_000),
    summary: z.string().max(10_000),
    featured_image: z.string().url().max(2048).regex(/^https?:\/\//i, 'must be an http(s) address').nullable(),
    featured_image_alt: z.string().max(1000).nullable(),
    seo_title: z.string().max(1000).nullable(),
    meta_description: z.string().max(5000).nullable(),
  })
  .partial();

/** Refuses fields a post does not have, and values the post routes would refuse (400). */
export function checkPostFields(fields: Record<string, unknown>): Record<string, unknown> {
  const unknown = Object.keys(fields).filter((k) => !(POST_FIELDS as readonly string[]).includes(k));
  if (unknown.length) throw ApiError.badRequest(`A post has no field ${unknown.map((k) => `"${k}"`).join(', ')}. Its fields are: ${POST_FIELDS.join(', ')}`);
  const result = postFieldValues.safeParse(fields);
  if (!result.success) {
    const issue = result.error.issues[0]!;
    throw ApiError.badRequest(`fields.${issue.path.join('.')}: ${issue.message}`);
  }
  return result.data;
}

/** How an item is named in an export selection (`page:landing/home`, `post:hello`, `collection_item:products/12`). */
export function selectorOf(item: LocatedContent): string {
  if (item.kind === 'page') return `page:${item.pageType}/${item.slug}`;
  if (item.kind === 'post') return `post:${item.slug}`;
  return `collection_item:${item.collectionKey}/${item.numericId}`;
}

/**
 * Change fields of an item as a **draft**: the content service merges them into the latest version and writes a
 * new draft version, and what is published stays live until someone publishes. `publish: true` publishes.
 * As with the single-item routes, a field the type does not have is refused, and so is publishing what does not
 * fit it (spec 079). A post has a fixed set of fields.
 */
export async function updateFieldsById(
  organizationId: string, type: ContentType, contentId: string,
  input: { fields: Record<string, unknown>; locale?: string | undefined; publish?: boolean | undefined }, log?: Log
): Promise<LocatedContent> {
  const item = await requireContent(organizationId, type, contentId);
  if (input.locale !== undefined && !LOCALE.test(input.locale)) throw ApiError.badRequest('locale is not a language code');
  const status: ContentStatusValue = input.publish ? 'published' : 'draft';
  const locale = input.locale ?? item.locales[0];
  if (item.kind === 'post') {
    await posts.update(organizationId, item.slug, { ...checkPostFields(input.fields), status, ...(locale && { locale }) });
  } else if (item.kind === 'page') {
    await pages.update(organizationId, item.pageType, item.slug, { fields: input.fields, status, ...(locale && { locale }) });
  } else {
    await collections.update(organizationId, item.collectionKey, item.numericId, { fields: input.fields, status, ...(locale && { locale }) }, 'PATCH');
  }
  // A draft saved over a live item is a draft event: the item is not unpublished
  await emitContentEvent(organizationId, item.kind, { action: 'updated', status }, eventData(item, locale), log);
  return item;
}

async function freeSlug(taken: (slug: string) => Promise<boolean>, base: string): Promise<string> {
  const stem = `${base}`.slice(0, 240);
  for (let n = 1; n <= 50; n++) {
    const slug = n === 1 ? `${stem}-copy` : `${stem}-copy-${n}`;
    if (!(await taken(slug))) return slug;
  }
  throw ApiError.conflict('There are already 50 copies of this item');
}

/** The newest version of each language, the first one first */
function latestPerLocale<V extends { locale: string; versionNumber: number }>(versions: V[]): V[] {
  const latest = new Map<string, V>();
  for (const v of [...versions].sort((a, b) => a.versionNumber - b.versionNumber)) latest.set(v.locale, v);
  return [...latest.values()];
}
// Stored values, copied as they are (not checked as new input; see seo-write.ts)
const seoOf = (v: { seo: unknown }) => (v.seo && typeof v.seo === 'object' ? { seo: storedSeoCopy(v.seo as SeoFieldsInput) } : {});

/**
 * Copy an item as a new **draft**: every language's latest content and search settings, through the create and
 * update services (versions, slug rules, events). Returns the copy's selector.
 */
export async function duplicateById(organizationId: string, type: ContentType, contentId: string, log?: Log): Promise<string> {
  const item = await requireContent(organizationId, type, contentId);
  // Spec 073: a copy of a restricted item is restricted to the same visitors, never public by accident
  const select = { accessMode: true, accessTags: true } as const;
  const row = item.kind === 'page' ? await prisma.page.findUnique({ where: { id: item.id }, select }) : item.kind === 'post' ? await prisma.post.findUnique({ where: { id: item.id }, select }) : await prisma.collectionItem.findUnique({ where: { id: item.id }, select });
  const access = row ? accessOf(row) : undefined;

  if (item.kind === 'page') {
    const [first, ...rest] = latestPerLocale(await prisma.pageVersion.findMany({ where: { pageId: item.id } }));
    if (!first) throw ApiError.badRequest('This page has no content to copy');
    const slug = await freeSlug(async (s) => !!(await prisma.page.findFirst({ where: { organizationId, slug: s, deletedAt: null }, select: { id: true } })), item.slug);
    await pages.create(organizationId, { page_type: item.pageType === '*' ? null : item.pageType, slug, status: 'draft', access, fields: first.fields as Record<string, unknown>, locale: first.locale, ...seoOf(first) }, undefined, first.fields as Record<string, unknown>);
    for (const v of rest) await pages.update(organizationId, item.pageType, slug, { fields: v.fields as Record<string, unknown>, status: 'draft', locale: v.locale, ...seoOf(v) }, v.fields as Record<string, unknown>);
    await emitContentEvent(organizationId, 'page', { action: 'created', status: 'draft' }, { slug, page_type: item.pageType }, log);
    return `page:${item.pageType}/${slug}`;
  }
  if (item.kind === 'post') {
    const post = await prisma.post.findFirstOrThrow({
      where: { id: item.id, organizationId },
      include: { author: { select: { slug: true } }, categories: { include: { category: { select: { slug: true } } } }, tags: { include: { tag: { select: { slug: true } } } }, versions: true },
    });
    const [first, ...rest] = latestPerLocale(post.versions);
    if (!first) throw ApiError.badRequest('This post has no content to copy');
    const slug = await freeSlug(async (s) => !!(await prisma.post.findFirst({ where: { organizationId, slug: s, deletedAt: null }, select: { id: true } })), item.slug);
    const input = (v: typeof first, title: string) => ({
      title,
      body: v.body ?? undefined,
      summary: v.summary ?? undefined,
      featured_image: v.featuredImage ?? undefined,
      featured_image_alt: v.featuredImageAlt ?? undefined,
      seo_title: v.seoTitle ?? undefined,
      meta_description: v.seoDescription ?? undefined,
      locale: v.locale,
      ...seoOf(v),
    });
    await posts.create(organizationId, { ...input(first, `${first.title} (copy)`.slice(0, 255)), slug, status: 'draft', access, author: post.author.slug, categories: post.categories.map((c) => c.category.slug), tags: post.tags.map((t) => t.tag.slug) } as never);
    for (const v of rest) await posts.update(organizationId, slug, { ...input(v, v.title), status: 'draft' } as never);
    await emitContentEvent(organizationId, 'post', { action: 'created', status: 'draft' }, { slug }, log);
    return `post:${slug}`;
  }
  const [first, ...rest] = latestPerLocale(await prisma.collectionItemVersion.findMany({ where: { collectionItemId: item.id } }));
  if (!first) throw ApiError.badRequest('This item has no content to copy');
  // The create service gives the new item its number: the copy is the newest item above the highest there was.
  // (Another item created in the same collection at the same instant could be named instead; the copy still exists.)
  const inCollection = { organizationId, collection: { key: item.collectionKey } };
  const before = await prisma.collectionItem.findFirst({ where: inCollection, orderBy: { numericId: 'desc' }, select: { numericId: true } });
  await collections.create(organizationId, { key: item.collectionKey, status: 'draft', access, fields: first.fields as Record<string, unknown>, locale: first.locale, ...seoOf(first) }, first.fields as Record<string, unknown>);
  const made = await prisma.collectionItem.findFirst({ where: { ...inCollection, numericId: { gt: before?.numericId ?? 0 } }, orderBy: { numericId: 'asc' }, select: { numericId: true } });
  if (!made) throw ApiError.internal('The copy could not be found after it was made');
  for (const v of rest) await collections.update(organizationId, item.collectionKey, made.numericId, { fields: v.fields as Record<string, unknown>, status: 'draft', locale: v.locale, ...seoOf(v) }, 'PATCH', v.fields as Record<string, unknown>);
  await emitContentEvent(organizationId, 'collection_item', { action: 'created', status: 'draft' }, { collection: item.collectionKey }, log);
  return `collection_item:${item.collectionKey}/${made.numericId}`;
}

/**
 * Copy an item's latest content from one language into another, as a draft there. The source language is kept:
 * removing it would delete its version history. (The operation is named `move_locale`; after it, the source is
 * unpublished or deleted by whoever decides that.)
 */
export async function copyLocaleById(organizationId: string, type: ContentType, contentId: string, from: string, to: string, log?: Log): Promise<LocatedContent> {
  if (!LOCALE.test(from) || !LOCALE.test(to) || from === to) throw ApiError.badRequest('from_locale and to_locale must be two different language codes');
  const item = await requireContent(organizationId, type, contentId);
  if (!item.locales.includes(from)) throw ApiError.badRequest(`This item has no content in "${from}"`);
  if (item.kind === 'post') {
    const v = await prisma.postVersion.findFirstOrThrow({ where: { postId: item.id, locale: from }, orderBy: { versionNumber: 'desc' } });
    await posts.update(organizationId, item.slug, { title: v.title, body: v.body ?? undefined, summary: v.summary ?? undefined, featured_image: v.featuredImage, featured_image_alt: v.featuredImageAlt, seo_title: v.seoTitle, meta_description: v.seoDescription, status: 'draft', locale: to } as never);
  } else if (item.kind === 'page') {
    const v = await prisma.pageVersion.findFirstOrThrow({ where: { pageId: item.id, locale: from }, orderBy: { versionNumber: 'desc' } });
    await pages.update(organizationId, item.pageType, item.slug, { fields: v.fields as Record<string, unknown>, status: 'draft', locale: to } as never, v.fields as Record<string, unknown>);
  } else {
    const v = await prisma.collectionItemVersion.findFirstOrThrow({ where: { collectionItemId: item.id, locale: from }, orderBy: { versionNumber: 'desc' } });
    await collections.update(organizationId, item.collectionKey, item.numericId, { fields: v.fields as Record<string, unknown>, status: 'draft', locale: to } as never, 'PATCH', v.fields as Record<string, unknown>);
  }
  await emitContentEvent(organizationId, item.kind, { action: 'updated', previousStatus: item.status }, eventData(item, to), log);
  return item;
}

/**
 * Remove an item for good. Only an item that is already in the trash, so nothing live disappears in one step.
 * Its versions go with it, and so does what pointed at it: schedules, reviews and their history, preview links.
 */
export async function hardDeleteById(organizationId: string, type: ContentType, contentId: string): Promise<void> {
  if (typeof contentId !== 'string' || contentId.length === 0 || contentId.length > 64) throw ApiError.notFound('Content');
  const where = { id: contentId, organizationId };
  const row =
    type === 'PAGE'
      ? await prisma.page.findFirst({ where, select: { deletedAt: true } })
      : type === 'POST'
        ? await prisma.post.findFirst({ where, select: { deletedAt: true } })
        : await prisma.collectionItem.findFirst({ where, select: { deletedAt: true } });
  if (!row) throw ApiError.notFound('Content');
  if (!row.deletedAt) throw ApiError.conflict('Only an item in the trash can be deleted for good. Delete it first.');
  await prisma.$transaction(async (tx) => {
    // The item first, and only if it is still in the trash at this moment (a restore may have brought it back)
    const trashed = { ...where, deletedAt: { not: null } };
    const { count } =
      type === 'PAGE' ? await tx.page.deleteMany({ where: trashed }) : type === 'POST' ? await tx.post.deleteMany({ where: trashed }) : await tx.collectionItem.deleteMany({ where: trashed });
    if (count === 0) throw ApiError.conflict('Only an item in the trash can be deleted for good. Delete it first.');
    const points = { organizationId, contentType: type, contentId };
    await tx.contentSchedule.deleteMany({ where: points });
    await tx.workflowInstance.deleteMany({ where: points });
    const links = await tx.previewLink.findMany({ where: points, select: { id: true } });
    await tx.previewVerificationCode.deleteMany({ where: { previewLinkId: { in: links.map((l) => l.id) } } });
    await tx.previewLink.deleteMany({ where: points });
    // Spec 071: its review notes (replies go with them)
    await tx.contentNote.deleteMany({ where: points });
  });
}
