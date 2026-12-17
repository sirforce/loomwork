/**
 * Turn database records into resolveSeo inputs (spec 039).
 */
import type { Author, Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { resolveSeo } from './resolve-seo.js';
import { typeSeoFromSchema, type SeoContext } from './site.service.js';
import type { ResolvedSeo, SeoAuthor, SeoFields, SeoItem, TypeSeoConfig } from './seo.types.js';

const asSeo = (v: unknown): SeoFields | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as SeoFields) : null);
const iso = (d: Date | null | undefined): string | null => (d instanceof Date ? d.toISOString() : null);
const asFields = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export interface PageLike {
  slug: string;
  publishedAt: Date | null;
  updatedAt: Date;
  pageType?: { slug: string; schema: Prisma.JsonValue } | null;
}
export interface PageVersionLike { title: string; locale?: string; fields: Prisma.JsonValue; seo?: Prisma.JsonValue | null }

export interface PostVersionLike {
  title: string;
  body: string;
  summary: string | null;
  featuredImage: string | null;
  featuredImageAlt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seo?: Prisma.JsonValue | null;
}
export interface PostLike {
  slug: string;
  publishedAt: Date | null;
  updatedAt: Date;
  author?: Author | null;
  /** For article:section and article:tag (spec 062), when loaded. */
  categories?: Array<{ category: { name: string } }>;
  tags?: Array<{ tag: { name: string } }>;
}

export interface ItemLike {
  numericId: number;
  publishedAt: Date | null;
  updatedAt: Date;
  collection?: { key: string; schema: Prisma.JsonValue } | null;
}
export interface ItemVersionLike { fields: Prisma.JsonValue; seo?: Prisma.JsonValue | null }

export interface SeoSubject {
  item: SeoItem;
  seo: SeoFields | null;
  type: TypeSeoConfig | null;
}

export function pageSubject(page: PageLike, version: PageVersionLike): SeoSubject {
  const fields = asFields(version.fields);
  return {
    item: {
      kind: 'page',
      slug: page.slug,
      type: page.pageType?.slug ?? null,
      title: (typeof fields.title === 'string' && fields.title) || version.title || page.slug,
      fields,
      published: iso(page.publishedAt),
      updated: iso(page.updatedAt),
    },
    seo: asSeo(version.seo),
    type: typeSeoFromSchema(page.pageType?.schema),
  };
}

export function authorFor(author: Author | null | undefined): SeoAuthor | null {
  if (!author) return null;
  const sameAs = [author.linkedin, author.twitter, author.facebook, author.instagram, author.pinterest]
    .filter((v): v is string => !!v)
    .map((v) => (/^https?:\/\//.test(v) ? v : v.startsWith('@') ? `https://x.com/${v.slice(1)}` : null))
    .filter((v): v is string => !!v);
  return {
    name: `${author.firstName} ${author.lastName}`.trim(),
    image: author.profileImage,
    ...(sameAs.length && { same_as: sameAs }),
  };
}

/** Post seo values, with the legacy seoTitle / seoDescription columns filling title / description. */
export function postSeoFields(version: PostVersionLike): SeoFields | null {
  const seo = { ...(asSeo(version.seo) ?? {}) };
  if (!seo.title && version.seoTitle) seo.title = version.seoTitle;
  if (!seo.description && version.seoDescription) seo.description = version.seoDescription;
  return Object.keys(seo).length ? seo : null;
}

export function postSubject(post: PostLike, version: PostVersionLike): SeoSubject {
  return {
    item: {
      kind: 'post',
      slug: post.slug,
      title: version.title,
      fields: {},
      body: version.body,
      summary: version.summary,
      featured_image: version.featuredImage,
      featured_image_alt: version.featuredImageAlt,
      published: iso(post.publishedAt),
      updated: iso(post.updatedAt),
      author: authorFor(post.author),
      section: post.categories?.[0]?.category.name ?? null,
      tags: post.tags?.map((t) => t.tag.name) ?? [],
    },
    seo: postSeoFields(version),
    type: null,
  };
}

export function itemSubject(item: ItemLike, version: ItemVersionLike): SeoSubject {
  const fields = asFields(version.fields);
  const title = ['title', 'name', 'question', 'heading'].map((k) => fields[k]).find((v) => typeof v === 'string' && v) as string | undefined;
  return {
    item: {
      kind: 'collection_item',
      slug: typeof fields.slug === 'string' ? fields.slug : null,
      id: item.numericId,
      type: item.collection?.key ?? null,
      title: title ?? `${item.collection?.key ?? 'item'} #${item.numericId}`,
      fields,
      published: iso(item.publishedAt),
      updated: iso(item.updatedAt),
    },
    seo: asSeo(version.seo),
    type: typeSeoFromSchema(item.collection?.schema),
  };
}

export function resolveSubject(ctx: SeoContext, subject: SeoSubject, locale: string, locales: string[]): ResolvedSeo {
  return resolveSeo(ctx.site, subject.type, subject.item, subject.seo, locale, locales, ctx.media);
}

type Kind = 'page' | 'post' | 'collection_item';

/**
 * Locales each item has a (published, unless preview) version in, for hreflang.
 * Skips the query when the environment has a single locale.
 */
export async function localesById(ctx: SeoContext, kind: Kind, ids: string[], preview: boolean): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (ids.length === 0) return map;
  if (ctx.locales.length <= 1) {
    for (const id of ids) map.set(id, [ctx.defaultLocale]);
    return map;
  }
  const draft = preview ? {} : { isDraft: false };
  let rows: Array<{ id: string; locale: string }>;
  if (kind === 'page') {
    rows = (await prisma.pageVersion.findMany({ where: { pageId: { in: ids }, ...draft }, select: { pageId: true, locale: true }, distinct: ['pageId', 'locale'] }))
      .map((r) => ({ id: r.pageId, locale: r.locale }));
  } else if (kind === 'post') {
    rows = (await prisma.postVersion.findMany({ where: { postId: { in: ids }, ...draft }, select: { postId: true, locale: true }, distinct: ['postId', 'locale'] }))
      .map((r) => ({ id: r.postId, locale: r.locale }));
  } else {
    rows = (await prisma.collectionItemVersion.findMany({ where: { collectionItemId: { in: ids }, ...draft }, select: { collectionItemId: true, locale: true }, distinct: ['collectionItemId', 'locale'] }))
      .map((r) => ({ id: r.collectionItemId, locale: r.locale }));
  }
  for (const r of rows) {
    if (!ctx.locales.includes(r.locale)) continue;
    map.set(r.id, [...(map.get(r.id) ?? []), r.locale]);
  }
  for (const [id, list] of map) map.set(id, ctx.locales.filter((l) => list.includes(l)));
  return map;
}
