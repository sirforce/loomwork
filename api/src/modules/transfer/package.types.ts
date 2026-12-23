/**
 * The Loomwork package, format version 1 (spec 050). Content refers to other
 * content by natural keys (slugs, keys), so packages move between environments.
 */

import type { SeoFields, SiteSettings } from '../seo/seo.types.js';

import type { EncryptedSection, PackageEncryption } from './package-crypto.js';
import type { CrossEnvironmentOptions } from './cross-environment.js';

export const PACKAGE_FORMAT = 'loomwork-package';
/** Version 1 is the plain content package (spec 050). Version 2 adds a manifest with checksums (spec 064). */
export const PACKAGE_VERSION = 2;
export const READABLE_PACKAGE_VERSIONS = [1, 2] as const;

export type Status = 'draft' | 'published' | 'scheduled';
export type ScopeKind = 'full' | 'selection' | 'item';

export interface PackagePageType { slug: string; name: string; schema: unknown }
/** Spec 079: a component of the library */
export interface PackageComponent { key: string; name: string | null; description: string | null; fields: unknown }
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

/** Spec 075: a documentation workspace and its versions. Maintainers are people, and stay behind. */
export interface PackageDocWorkspace {
  key: string;
  name: string;
  url_pattern: string;
  locales: { locales: string[]; default_locale: string } | null;
  versions: Array<{ label: string; status: 'draft' | 'published' | 'archived'; is_latest: boolean; indexable: boolean }>;
}

export interface PackagePage {
  slug: string;
  /** Spec 078: the same thing in every environment it was copied to. Older packages have none. */
  origin_key?: string;
  /** Spec 075: a doc page's place: its workspace, version, name there, parent (by name) and order */
  doc?: { workspace: string; version: string; slug: string; parent: string | null; order: number };
  /** Spec 074: where it came from in an import, so that importing that site again still updates it */
  import_ref?: string | null;
  /** Spec 073: who among a site's visitors may read it. Left out by packages made before it: an import then leaves an existing item's access as it is, and a new item is public. */
  access?: { mode: 'public' | 'restricted'; tags: string[] };
  page_type: string | null;
  status: Status;
  published_at: string | null;
  versions: Array<{ locale: string; title: string; fields: Record<string, unknown>; is_draft: boolean; seo?: SeoFields | null }>;
}

export interface PackagePost {
  slug: string;
  /** Spec 078: the same thing in every environment it was copied to. Older packages have none. */
  origin_key?: string;
  /** Spec 074: where it came from in an import */
  import_ref?: string | null;
  /** Spec 073: who among a site's visitors may read it. Left out by packages made before it: an import then leaves an existing item's access as it is, and a new item is public. */
  access?: { mode: 'public' | 'restricted'; tags: string[] };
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
  /** Spec 078: the same thing in every environment it was copied to. Older packages have none. */
  origin_key?: string;
  /** Spec 073: who among a site's visitors may read it. Left out by packages made before it: an import then leaves an existing item's access as it is, and a new item is public. */
  access?: { mode: 'public' | 'restricted'; tags: string[] };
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
  /** Spec 078: the same thing in every environment it was copied to. Older packages have none. */
  origin_key?: string;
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
  /** `installation` and `tenant_id` (spec 064 §7.3, §7.4) tell a sibling environment from another tenant's or installation's */
  source: { name: string; slug: string; environment_id?: string | null; tenant_id?: string | null; installation?: string };
  /** Keyed by content kind, plus `site` when the package has site settings */
  sections: Record<string, ManifestSection>;
  /** Files that are in the package (inline media), by their bytes */
  media: Array<{ ref: string; bytes: number; sha256: string }>;
  /** What a backup never holds, so nobody assumes it does */
  not_included: string[];
  /** Present when the package has encrypted sections: how to derive the key again, and the hint. Never the password. */
  encryption?: PackageEncryption;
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
  /** Spec 079: the component library (older packages have none: their page types carry the definitions) */
  components?: PackageComponent[];
  authors: PackageAuthor[];
  categories: PackageTerm[];
  tags: PackageTerm[];
  pages: PackagePage[];
  posts: PackagePost[];
  collection_items: PackageCollectionItem[];
  media: PackageMedia[];
  /** Spec 039: redirects (added in a backward-compatible way; older packages have none) */
  redirects: PackageRedirect[];
  /** Spec 075: documentation workspaces (older packages have none) */
  docs?: PackageDocWorkspace[];
  /** Spec 053: forms (added in a backward-compatible way; older packages have none) */
  forms: PackageForm[];
  /** Spec 039: site SEO settings, full exports only; merged on import, never replacing the target's base_url */
  site?: SiteSettings;
  /** Spec 064, complete packages (backups) only: every version of every item, not just the latest */
  history?: PackageHistory;
  /** Review notes on content (spec 071); complete packages only */
  notes?: PackageNote[];
  /** Spec 064, complete packages only: content schedules */
  schedules?: PackageSchedule[];
  /** Spec 064, complete packages only: the environment's settings, without `site` (which has its own section) */
  settings?: PackageSettings;
  /** Spec 064, complete packages only: webhooks and payment providers, never their secrets */
  integrations?: PackageIntegrations;
  /** Spec 064 §5: sections that hold personal data or secrets, each encrypted with the backup password */
  encrypted?: Record<string, EncryptedSection>;
}

/** The sections that are only ever written encrypted. */
export const ENCRYPTED_SECTIONS = ['personal', 'secrets'] as const;
/** What a backup holds beside content (spec 064 §6). */
export type BackupLevel = 'content' | 'personal' | 'everything';

/** Sections only a complete package (a backup) has. Each has its own checksum in the manifest. */
export const EXTRA_SECTIONS = ['history', 'schedules', 'notes', 'settings', 'integrations'] as const;
export type ExtraSection = (typeof EXTRA_SECTIONS)[number];

export interface PackageHistoryVersion {
  version: number;
  locale: string;
  is_draft: boolean;
  /** DRAFT | PUBLISHED | RESTORED | SUPERSEDED */
  status: string;
  created_at: string;
  change_summary: string | null;
  changed_fields: string[];
  seo?: unknown;
  // Pages and collection items
  title?: string;
  fields?: Record<string, unknown>;
  // Posts
  body?: string;
  summary?: string | null;
  featured_image?: string | null;
  featured_image_alt?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
}

export interface PackageHistory {
  pages: Array<{ page_type: string | null; slug: string; versions: PackageHistoryVersion[] }>;
  posts: Array<{ slug: string; versions: PackageHistoryVersion[] }>;
  collection_items: Array<{ collection: string; ref: number; versions: PackageHistoryVersion[] }>;
  /** Spec 079: fields taken out of a page type or collection, and what each version held in them */
  retired_fields?: PackageRetiredField[];
  /** Spec 079: earlier definitions of page types, collections and components. **No people**, as for content versions */
  model_versions?: PackageModelVersion[];
}

export interface PackageModelVersion {
  /** One of the three */
  page_type?: string;
  collection?: string;
  component?: string;
  number: number;
  name: string | null;
  definition: unknown;
  own: string[];
  renames: unknown;
  summary: unknown;
  source: string;
  restored_from: number | null;
  created_at: string;
}

export interface PackageRetiredField {
  /** One of the two */
  page_type?: string;
  collection?: string;
  container: string;
  key: string;
  definition: unknown;
  reason: string;
  retired_at: string;
  values: Array<{ /** Of a page */ slug?: string; /** Of a collection item */ ref?: number; locale: string; version: number; at: string; value: unknown }>;
}

/**
 * Spec 071: a review note, named by its item's natural key (ids change on a Replace restore). **No people**: who
 * wrote it, who resolved it and who was mentioned are personal data, and travel in the encrypted `personal`
 * section (`note_people`), matched by `ref`.
 */
export interface PackageNote {
  /** The note's own id: kept on restore, and what `note_people` refers to */
  ref: string;
  content_type: 'page' | 'post' | 'collection_item';
  page_type?: string | null;
  slug?: string;
  collection?: string;
  ref_item?: number;
  type: string;
  body: string;
  status: string;
  locale: string | null;
  version: number | null;
  anchor: { field: string; block?: string } | null;
  resolved_at: string | null;
  edited_at: string | null;
  created_at: string;
  replies: Array<{ ref: string; body: string; edited_at: string | null; created_at: string }>;
}

export interface PackageSchedule {
  content_type: 'page' | 'post' | 'collection_item';
  /** Natural key of the content: page_type + slug, slug, or collection + ref */
  page_type?: string | null;
  slug?: string;
  collection?: string;
  ref?: number;
  schedule_type: string;
  publish_at: string | null;
  unpublish_at: string | null;
  recurring_rule: unknown;
  window_start: string | null;
  window_end: string | null;
  timezone: string;
  status: string;
  last_executed_at: string | null;
  next_execution_at: string | null;
  execution_count: number;
}

export interface PackageSettings {
  /** Organization settings (locales, default locale, form and retention settings), without `site` */
  organization: Record<string, unknown>;
  audit_retention: string;
  /**
   * Review workflows (spec 051): the definitions only. Items in review, their history, bulk operations and preview
   * links are work in flight, and are not in any package.
   */
  workflows?: PackageWorkflow[];
}

export interface PackageWorkflow {
  name: string;
  description: string | null;
  content_types: string[];
  is_default: boolean;
  is_active: boolean;
  /** Stages as stored; `specificAssignees` are Admin UI user ids, which mean something only on this installation */
  stages: unknown[];
}

export interface PackageIntegrations {
  /** Never the signing secret */
  webhooks: Array<{ name: string; url: string; events: string[]; is_active: boolean; include_answers: boolean; /** Whether it had a signing secret; never the secret */ has_secret: boolean }>;
  /** Never keys, and no hints of them */
  payment_providers: Array<{ provider: string; enabled: boolean; mode: string }>;
  /** Spec 067: HTTP gates. Never the signing secret. `id` lets a restore into the same environment keep the id that form pipelines' hook steps name. */
  hook_gates?: Array<{ id: string; name: string; events: string[]; url: string; timeout_ms: number; fail_mode: string; priority: number; include_answers: boolean; is_active: boolean }>;
}

/** Where a package comes from, seen from the environment it is restored into (spec 064 §7.2 to 7.4). */
/** `tenant`: another environment of the same tenant on this installation. `other`: another tenant or installation. */
export type SourceRelation = 'same' | 'tenant' | 'other';

export interface SectionOutcome {
  name: ExtraSection | (typeof ENCRYPTED_SECTIONS)[number];
  outcome: 'restored' | 'skipped';
  /** What was done or why not, in one sentence */
  detail: string;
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
  /** Spec 079: components of the library */
  components?: { created: number; updated: number; skipped: number };
  warnings: string[];
  /** Spec 064: `same` when the package was made in this environment */
  relation?: SourceRelation;
  /** Spec 064: what happened to each section only a complete package has */
  sections?: SectionOutcome[];
  /** Spec 064: what a person still has to do by hand after this restore */
  to_finish?: string[];
  /** Spec 064 §5: the package has encrypted sections and no password was given; the hint is the person's own */
  encryption?: { hint: string | null; sections: string[] };
  /** Spec 064 §7.3: what can be carried over from a sibling environment when asked for, one item at a time */
  options?: CrossEnvironmentOptions;
  /** Spec 064 §7.3: what was carried over because it was asked for */
  opted?: string[];
  /** Spec 064 §7.5: how many items were picked, when only picked items were restored */
  picked?: number;
  /** Spec 064 §7.1: the backup of the target made just before a Replace restore */
  safety_backup?: { id: string; label: string; expires_at: string };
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
