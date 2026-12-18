/**
 * The Loomwork package, format version 1 (spec 050). Content refers to other
 * content by natural keys (slugs, keys), so packages move between environments.
 */

import type { SeoFields, SiteSettings } from '../seo/seo.types.js';

export const PACKAGE_FORMAT = 'loomwork-package';
/** Version 1 is the plain content package (spec 050). Version 2 adds a manifest with checksums (spec 064). */
export const PACKAGE_VERSION = 2;
export const READABLE_PACKAGE_VERSIONS = [1, 2] as const;

export type Status = 'draft' | 'published' | 'scheduled';
export type ScopeKind = 'full' | 'selection' | 'item';

export interface PackagePageType { slug: string; name: string; schema: unknown }
export interface PackageCollection { key: string; name: string; schema: unknown }
export interface PackageAuthor {
  slug: string;
  first_name: string;
  last_name: string;
  email: string | null;
  bio: string | null;
  title: string | null;
  profile_image: string | null;
  social: { linkedin: string | null; twitter: string | null; facebook: string | null; instagram: string | null; pinterest: string | null };
}
export interface PackageTerm { slug: string; name: string }

export interface PackagePage {
  slug: string;
  page_type: string | null;
  status: Status;
  published_at: string | null;
  versions: Array<{ locale: string; title: string; fields: Record<string, unknown>; is_draft: boolean; seo?: SeoFields | null }>;
}

export interface PackagePost {
  slug: string;
  status: Status;
  published_at: string | null;
  author: string;
  categories: string[];
  tags: string[];
  versions: Array<{
    locale: string;
    title: string;
    body: string;
    summary: string | null;
    featured_image: string | null;
    featured_image_alt: string | null;
    seo_title: string | null;
    seo_description: string | null;
    is_draft: boolean;
    seo?: SeoFields | null;
  }>;
}

export interface PackageCollectionItem {
  collection: string;
  ref: number;
  status: Status;
  published_at: string | null;
  versions: Array<{ locale: string; fields: Record<string, unknown>; is_draft: boolean; seo?: SeoFields | null }>;
}

/** Spec 039 */
export interface PackageRedirect { from: string; to: string; status: number }

/**
 * Spec 053: a form (draft definition, settings and the published version). Submissions are never exported:
 * they are personal data.
 */
export interface PackageForm {
  key: string;
  name: string;
  description: string | null;
  status: 'draft' | 'published' | 'closed';
  definition: unknown;
  settings: unknown;
  published: { version: number; definition: unknown } | null;
}

export interface PackageMedia {
  ref: string;
  filename: string;
  mime_type: string;
  size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  metadata: unknown;
  /** Spec 063: credit line, creator, licence and where to get one (optional; older packages have none). */
  credit?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  license?: string | null;
  license_url?: string | null;
  acquire_license_page?: string | null;
  url: string;
  /** base64 file contents, present when exported with include_media: "inline" */
  data?: string;
}

/** One section's size and checksum (spec 064 §4). */
export interface ManifestSection {
  items: number;
  /** Bytes of the section's canonical JSON */
  bytes: number;
  sha256: string;
}

/** What a version 2 package says about itself, so it can be verified before anything is changed (spec 064 §4). */
export interface PackageManifest {
  created_at: string;
  source: { name: string; slug: string; environment_id?: string | null };
  /** Keyed by content kind, plus `site` when the package has site settings */
  sections: Record<string, ManifestSection>;
  /** Files that are in the package (inline media), by their bytes */
  media: Array<{ ref: string; bytes: number; sha256: string }>;
  /** What a backup never holds, so nobody assumes it does */
  not_included: string[];
  /** Over everything above: an edited manifest does not verify */
  package_sha256: string;
}

export interface LoomworkPackage {
  format: typeof PACKAGE_FORMAT;
  version: (typeof READABLE_PACKAGE_VERSIONS)[number];
  /** Version 2 only */
  manifest?: PackageManifest;
  exported_at: string;
  source: { name: string; slug: string };
  scope: { kind: ScopeKind; items?: string[] };
  page_types: PackagePageType[];
  collections: PackageCollection[];
  authors: PackageAuthor[];
  categories: PackageTerm[];
  tags: PackageTerm[];
  pages: PackagePage[];
  posts: PackagePost[];
  collection_items: PackageCollectionItem[];
  media: PackageMedia[];
  /** Spec 039: redirects (added in a backward-compatible way; older packages have none) */
  redirects: PackageRedirect[];
  /** Spec 053: forms (added in a backward-compatible way; older packages have none) */
  forms: PackageForm[];
  /** Spec 039: site SEO settings, full exports only; merged on import, never replacing the target's base_url */
  site?: SiteSettings;
}

export const CONTENT_KINDS = [
  'page_types',
  'collections',
  'authors',
  'categories',
  'tags',
  'pages',
  'posts',
  'collection_items',
  'media',
  'redirects',
  'forms',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export type KindCounts = Record<ContentKind, number>;

export function emptyCounts(): KindCounts {
  return Object.fromEntries(CONTENT_KINDS.map((k) => [k, 0])) as KindCounts;
}

/** The result of checking a package against its manifest (spec 064 §4). Checking changes nothing. */
export interface VerifyReport {
  /** Nothing is damaged. A version 1 package has no checksums, so it is `ok` and not `verifiable` */
  ok: boolean;
  verifiable: boolean;
  version: number;
  manifest_ok: boolean;
  sections: Array<{ name: string; items: number; status: 'ok' | 'mismatch' | 'missing' }>;
  media: { files: number; checked: number; damaged: string[] };
  /** Names of the damaged sections */
  damaged: string[];
}

export interface ImportReport {
  dry_run: boolean;
  mode: ImportMode;
  /** Present when the package was checked against its manifest */
  verification?: VerifyReport;
  created: KindCounts;
  updated: KindCounts;
  skipped: KindCounts;
  deleted: KindCounts;
  warnings: string[];
}

/** `update_media` refreshes existing media (matched by file name) and their references only; see update-media.service.ts. */
export type ImportMode = 'merge' | 'skip_existing' | 'replace' | 'update_media';

/** Fields in a page type / collection schema that hold collection item ids. */
export function collectionReferenceFields(schema: unknown): string[] {
  const fields = (schema as { fields?: Array<Record<string, unknown>> } | null)?.fields ?? [];
  return fields
    .filter((f) => f.type === 'reference' && f.reference_type === 'collection' && typeof f.key === 'string')
    .map((f) => f.key as string);
}
