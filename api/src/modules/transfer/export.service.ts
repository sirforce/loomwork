import { accessOf } from '../visitor-access/access.js';
import { creditsOf } from '../media/media-credits.js';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver } from '../../shared/storage/index.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { getStoredSite } from '../seo/site.service.js';
import type { SeoFields } from '../seo/seo.types.js';
import {
  PACKAGE_FORMAT,
  CONTENT_KINDS,
  type ContentKind,
  type LoomworkPackage,
  type PackageMedia,
  type PackageForm,
  type ScopeKind,
  type Status,
} from './package.types.js';
import { componentsFor, packed } from './components.js';
import { sealPackage } from './manifest.js';
import { installationFingerprint } from '../commerce/secret-box.js';
import { exportCompleteSections } from './complete.js';
import { exportPersonal, exportSecrets } from './sensitive.js';
import { encryptSections, encryptSectionsToKey, type BackupKey, type PackageEncryption } from './package-crypto.js';
import type { BackupLevel } from './package.types.js';

export interface ExportOptions {
  /** Selection (spec 050); omit for a full export. */
  items?: string[] | undefined;
  /** 'inline' embeds media files as base64; 'reference' keeps URLs only. */
  includeMedia?: 'inline' | 'reference' | undefined;
  /**
   * Spec 064: a complete package, as backups are: also the full version history, schedules, settings and
   * integrations (never their secrets). Full exports only.
   */
  complete?: boolean | undefined;
  /**
   * Spec 064 §6: `personal` adds orders and form submissions; `everything` also signing secrets and provider
   * keys. Both are written encrypted only, so both need `password`. Complete packages only.
   */
  level?: BackupLevel | undefined;
  /** Used once to derive the key, then dropped. Never stored or logged. */
  password?: string | undefined;
  /** Stored in clear in the manifest */
  hint?: string | null | undefined;
  /** Tests only: a cheaper key derivation */
  cost?: { n?: number } | undefined;
  /**
   * Spec 064 §8: encrypt to this backup key instead of a typed password (nightly backups, where nobody is there
   * to type one). Only the password the key was derived from opens the result.
   */
  backupKey?: BackupKey | undefined;
}

const toStatus = (s: string) => s.toLowerCase() as Status;
/** A version's seo values (spec 039), only when it has some */
const seoOf = (v: { seo?: unknown }) => (v.seo && typeof v.seo === 'object' ? { seo: v.seo as SeoFields } : {});

/** Latest version per (locale, draft flag), oldest locale first. */
function latestVersions<V extends { locale: string; isDraft: boolean; versionNumber: number }>(versions: V[]): V[] {
  const latest = new Map<string, V>();
  for (const v of versions) {
    const key = `${v.locale}:${v.isDraft}`;
    const current = latest.get(key);
    if (!current || v.versionNumber > current.versionNumber) latest.set(key, v);
  }
  // A draft that was published since is not a draft over what is live: it is history. Carrying it would make
  // it the newest version wherever the package lands, as unpublished changes nobody made.
  const waiting = [...latest.values()].filter((v) => !v.isDraft || v.versionNumber > (latest.get(`${v.locale}:false`)?.versionNumber ?? 0));
  return waiting.sort((a, b) => a.locale.localeCompare(b.locale) || Number(a.isDraft) - Number(b.isDraft));
}

interface Selection {
  kinds: Set<ContentKind>;
  pages: Array<{ type: string; slug: string }>;
  posts: string[];
  items: Array<{ key: string; ref: number }>;
  media: string[];
  forms: string[];
  components: string[];
  allComponents: boolean;
}

function parseSelection(items: string[]): Selection {
  const sel: Selection = { kinds: new Set(), pages: [], posts: [], items: [], media: [], forms: [], components: [], allComponents: false };
  for (const raw of items) {
    const item = raw.trim();
    if ((CONTENT_KINDS as readonly string[]).includes(item)) {
      sel.kinds.add(item as ContentKind);
      continue;
    }
    const [kind, rest = ''] = item.split(/:(.*)/s);
    if (kind === 'page') {
      const [type, slug] = rest.includes('/') ? rest.split(/\/(.*)/s) : ['*', rest];
      if (!slug) throw ApiError.validationError({ items: [`Invalid page selector "${item}"`] });
      sel.pages.push({ type: type!, slug });
    } else if (kind === 'post' && rest) {
      sel.posts.push(rest);
    } else if (kind === 'collection_item' && rest.includes('/')) {
      const [key, ref] = rest.split('/');
      sel.items.push({ key: key!, ref: Number(ref) });
    } else if (kind === 'media' && rest) {
      sel.media.push(rest);
    } else if (kind === 'form' && rest) {
      sel.forms.push(rest);
    } else if (kind === 'component' && rest) {
      sel.components.push(rest);
    } else if (item === 'components') {
      sel.allComponents = true;
    } else {
      throw ApiError.validationError({ items: [`Unknown selector "${item}"`] });
    }
  }
  return sel;
}

/** Every string in a value, recursively. */
function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

/**
 * Export content as a Loomwork package: everything, a selection of kinds and
 * items, or a single item, always with what the selected content depends on.
 */
export async function exportPackage(organizationId: string, options: ExportOptions = {}): Promise<LoomworkPackage> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, slug: true, externalId: true, tenantExternalId: true } });
  const full = !options.items || options.items.length === 0;
  const sel = full ? null : parseSelection(options.items!);
  const scopeKind: ScopeKind = full
    ? 'full'
    : sel!.kinds.size === 0 && options.items!.length === 1
      ? 'item'
      : 'selection';
  const wants = (kind: ContentKind) => full || sel!.kinds.has(kind);
  const live = { organizationId, deletedAt: null };

  // --- Pages -----------------------------------------------------------------
  const pageWhere = wants('pages')
    ? live
    : sel!.pages.length
      ? {
          ...live,
          OR: sel!.pages.map(({ type, slug }) =>
            type === '*' ? { slug, pageTypeId: null } : { slug, pageType: { slug: type } }
          ),
        }
      : null;
  const pages = pageWhere
    ? await prisma.page.findMany({ where: pageWhere, include: { pageType: true, versions: true, docVersion: { include: { workspace: true } } }, orderBy: { slug: 'asc' } })
    : [];

  // --- Posts -----------------------------------------------------------------
  const postWhere = wants('posts') ? live : sel!.posts.length ? { ...live, slug: { in: sel!.posts } } : null;
  const posts = postWhere
    ? await prisma.post.findMany({
        where: postWhere,
        include: {
          author: true,
          categories: { include: { category: true } },
          tags: { include: { tag: true } },
          versions: true,
        },
        orderBy: { slug: 'asc' },
      })
    : [];

  // --- Collection items --------------------------------------------------------
  const itemWhere = wants('collection_items')
    ? live
    : sel!.items.length
      ? { ...live, OR: sel!.items.map(({ key, ref }) => ({ numericId: ref, collection: { key } })) }
      : null;
  const items = itemWhere
    ? await prisma.collectionItem.findMany({ where: itemWhere, include: { collection: true, versions: true }, orderBy: { numericId: 'asc' } })
    : [];

  // --- Schemas and taxonomy, plus what the selected content needs ----------------
  const pageTypeSlugs = new Set(pages.flatMap((p) => (p.pageType ? [p.pageType.slug] : [])));
  const pageTypes = await prisma.pageType.findMany({
    where: wants('page_types') ? { organizationId } : { organizationId, slug: { in: [...pageTypeSlugs] } },
    orderBy: { slug: 'asc' },
  });
  const collectionKeys = new Set(items.map((i) => i.collection.key));
  const collections = await prisma.collection.findMany({
    where: wants('collections') ? { organizationId } : { organizationId, key: { in: [...collectionKeys] } },
    orderBy: { key: 'asc' },
  });
  const authors = await prisma.author.findMany({
    where: wants('authors') ? { organizationId } : { organizationId, slug: { in: posts.map((p) => p.author.slug) } },
    orderBy: { slug: 'asc' },
  });
  const categories = await prisma.category.findMany({
    where: wants('categories')
      ? { organizationId }
      : { organizationId, slug: { in: posts.flatMap((p) => p.categories.map((c) => c.category.slug)) } },
    orderBy: { slug: 'asc' },
  });
  const tags = await prisma.tag.findMany({
    where: wants('tags') ? { organizationId } : { organizationId, slug: { in: posts.flatMap((p) => p.tags.map((t) => t.tag.slug)) } },
    orderBy: { slug: 'asc' },
  });

  // Spec 075: the workspaces the exported doc pages are in (every workspace, for a full export)
  const docSlugById = new Map(pages.filter((p) => p.docSlug).map((p) => [p.id, p.docSlug!]));
  const docKeys = [...new Set(pages.filter((p) => p.docVersion).map((p) => p.docVersion!.workspace.key))];
  const docWorkspaces = full || docKeys.length
    ? await prisma.docWorkspace.findMany({ where: { organizationId, ...(!full && { key: { in: docKeys } }) }, include: { versions: { orderBy: { createdAt: 'asc' } } }, orderBy: { key: 'asc' } })
    : [];

  const packedTypes = pageTypes.map((t) => ({ slug: t.slug, name: t.name, schema: t.schema }));
  // Spec 079: the whole library, or what was asked for and what the page types carry
  const library = (await prisma.component.findMany({ where: { organizationId }, orderBy: { key: 'asc' } })).map((c) => packed(c.key, c));
  const carried = new Set(componentsFor(library, packedTypes));
  const components = wants('page_types') || sel?.allComponents ? library : library.filter((c) => carried.has(c) || sel!.components.includes(c.key));

  const pkg: LoomworkPackage = {
    format: PACKAGE_FORMAT,
    // Sealed as version 2, with its manifest, once everything is in (spec 064)
    version: 1,
    exported_at: new Date().toISOString(),
    source: { name: org.name, slug: org.slug },
    scope: full ? { kind: 'full' } : { kind: scopeKind, items: options.items! },
    page_types: packedTypes,
    ...(components.length > 0 && { components }),
    collections: collections.map((c) => ({ key: c.key, name: c.name, schema: c.schema })),
    authors: authors.map((a) => ({
      slug: a.slug,
      first_name: a.firstName,
      last_name: a.lastName,
      email: a.email,
      bio: a.bio,
      title: a.title,
      profile_image: a.profileImage,
      social: { linkedin: a.linkedin, twitter: a.twitter, facebook: a.facebook, instagram: a.instagram, pinterest: a.pinterest },
    })),
    categories: categories.map((c) => ({ slug: c.slug, name: c.name })),
    tags: tags.map((t) => ({ slug: t.slug, name: t.name })),
    pages: pages.map((p) => ({
      slug: p.slug,
      origin_key: p.originKey,
      ...(p.docVersion && p.docSlug && { doc: { workspace: p.docVersion.workspace.key, version: p.docVersion.label, slug: p.docSlug, parent: p.docParentId ? (docSlugById.get(p.docParentId) ?? null) : null, order: p.docOrder } }),
      page_type: p.pageType?.slug ?? null,
      access: accessOf(p),
      ...(p.importRef && { import_ref: p.importRef }),
      status: toStatus(p.status),
      published_at: p.publishedAt?.toISOString() ?? null,
      versions: latestVersions(p.versions).map((v) => ({
        locale: v.locale,
        title: v.title,
        fields: (v.fields ?? {}) as Record<string, unknown>,
        is_draft: v.isDraft,
        ...seoOf(v),
      })),
    })),
    posts: posts.map((p) => ({
      slug: p.slug,
      origin_key: p.originKey,
      access: accessOf(p),
      ...(p.importRef && { import_ref: p.importRef }),
      status: toStatus(p.status),
      published_at: p.publishedAt?.toISOString() ?? null,
      author: p.author.slug,
      categories: p.categories.map((c) => c.category.slug).sort(),
      tags: p.tags.map((t) => t.tag.slug).sort(),
      versions: latestVersions(p.versions).map((v) => ({
        locale: v.locale,
        title: v.title,
        body: v.body,
        summary: v.summary,
        featured_image: v.featuredImage,
        featured_image_alt: v.featuredImageAlt,
        seo_title: v.seoTitle,
        seo_description: v.seoDescription,
        is_draft: v.isDraft,
        ...seoOf(v),
      })),
    })),
    collection_items: items.map((i) => ({
      collection: i.collection.key,
      origin_key: i.originKey,
      ref: i.numericId,
      access: accessOf(i),
      status: toStatus(i.status),
      published_at: i.publishedAt?.toISOString() ?? null,
      versions: latestVersions(i.versions).map((v) => ({
        locale: v.locale,
        fields: (v.fields ?? {}) as Record<string, unknown>,
        is_draft: v.isDraft,
        ...seoOf(v),
      })),
    })),
    media: [],
    ...(docWorkspaces.length > 0 && {
      docs: docWorkspaces.map((w) => ({
        key: w.key,
        name: w.name,
        url_pattern: w.urlPattern,
        locales: (w.locales as { locales: string[]; default_locale: string } | null) ?? null,
        versions: w.versions.map((v) => ({ label: v.label, status: v.status.toLowerCase() as 'draft' | 'published' | 'archived', is_latest: v.isLatest, indexable: v.indexable })),
      })),
    }),
    redirects: wants('redirects')
      ? (await prisma.redirect.findMany({ where: { organizationId }, orderBy: { from: 'asc' } })).map((r) => ({ from: r.from, to: r.to, status: r.status }))
      : [],
    forms: [],
  };

  // Forms (spec 053): definition, settings and the published version; never submissions
  const formWhere = wants('forms') ? { organizationId } : sel!.forms.length ? { organizationId, key: { in: sel!.forms } } : null;
  if (formWhere) {
    const forms = await prisma.form.findMany({ where: formWhere, orderBy: { key: 'asc' }, include: { versions: true } });
    pkg.forms = forms.map((f) => {
      const published = f.publishedVersion ? f.versions.find((v) => v.version === f.publishedVersion) : undefined;
      return {
        key: f.key,
        name: f.name,
        description: f.description,
        status: f.status as PackageForm['status'],
        definition: f.definition,
        settings: f.settings ?? {},
        published: published ? { version: published.version, definition: published.definition } : null,
      };
    });
  }

  // Site settings travel with full exports (spec 039)
  if (full) {
    const site = await getStoredSite(organizationId);
    if (Object.keys(site).length) pkg.site = site;
  }

  // --- Media: everything for a full/media export, else what the content uses -----
  let mediaRows;
  if (wants('media')) {
    mediaRows = await prisma.media.findMany({ where: live, orderBy: { createdAt: 'asc' } });
  } else {
    const used = new Set(collectStrings({ ...pkg, media: [] }));
    const candidates = await prisma.media.findMany({ where: live, orderBy: { createdAt: 'asc' } });
    mediaRows = candidates.filter(
      (m) => sel!.media.includes(m.id) || [...used].some((s) => s.includes(m.url))
    );
  }

  const driver = options.includeMedia === 'inline' ? getStorageDriver() : null;
  pkg.media = await Promise.all(
    mediaRows.map(async (m): Promise<PackageMedia> => {
      const entry: PackageMedia = {
        ref: m.id,
        origin_key: m.originKey,
        filename: m.filename,
        mime_type: m.mimeType,
        size: m.size,
        width: m.width,
        height: m.height,
        duration: m.duration,
        metadata: m.metadata ?? null,
        ...creditsOf(m),
        url: m.url,
      };
      if (driver) entry.data = (await driver.get(m.storageKey)).toString('base64');
      return entry;
    })
  );

  if (full && options.complete) Object.assign(pkg, await exportCompleteSections(organizationId));

  // Personal data and secrets: never written unencrypted (spec 064, decision 9.1)
  const level: BackupLevel = options.level ?? 'content';
  let encryption: PackageEncryption | undefined;
  if (level !== 'content') {
    if (!full || !options.complete) throw ApiError.validationError({ level: ['Personal data and secrets are only part of a complete backup of the whole environment'] });
    if (!options.password && !options.backupKey) throw ApiError.validationError({ password: ['A backup with personal data or secrets needs a password: they are never written unencrypted'] });
    const sections: Record<string, unknown> = { personal: await exportPersonal(organizationId) };
    if (level === 'everything') sections.secrets = await exportSecrets(organizationId);
    const binding = { slug: org.slug, created_at: pkg.exported_at };
    const sealed = options.backupKey
      ? encryptSectionsToKey(options.backupKey, sections, binding)
      : encryptSections(options.password!, options.hint, sections, binding, options.cost);
    pkg.encrypted = sealed.encrypted;
    encryption = sealed.encryption;
  } else if (options.password) {
    throw ApiError.validationError({ password: ['A password is only used for a backup that holds personal data or secrets. Choose that level, or leave the password out'] });
  }
  return sealPackage(pkg, { environmentId: org.externalId, tenantId: org.tenantExternalId, installation: installationFingerprint(), ...(encryption && { encryption }) });
}
