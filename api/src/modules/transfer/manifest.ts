/**
 * The manifest of a version 2 package and the check against it (spec 064 §4).
 *
 * Every section and every file in the package has a SHA-256 checksum, and the manifest has one over itself. A
 * backup can so be verified before anything is changed: a file that was cut off, or damaged in storage, is
 * reported by section, not discovered half way through an import.
 *
 * A checksum shows damage. It does not prove who made the file: anyone who can edit the file can recompute it.
 */
import { createHash } from 'node:crypto';
import type { PackageEncryption } from './package-crypto.js';
import {
  CONTENT_KINDS,
  ENCRYPTED_SECTIONS,
  EXTRA_SECTIONS,
  PACKAGE_VERSION,
  type LoomworkPackage,
  type ManifestSection,
  type PackageManifest,
  type VerifyReport,
} from './package.types.js';

/** What no package holds (spec 064 §3). */
export const NOT_INCLUDED = ['audit_log', 'webhook_deliveries', 'form_drafts', 'form_upload_files', 'preview_links', 'rate_limit_counters', 'workflow_items_in_review', 'bulk_operations'];

/** JSON with object keys in sorted order: the same value gives the same text, whatever wrote the file. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

function section(value: unknown, items: number): ManifestSection {
  const text = canonicalJson(value);
  return { items, bytes: Buffer.byteLength(text), sha256: sha256(text) };
}

/** The media list without the files: each file has its own checksum. */
const mediaIndex = (media: LoomworkPackage['media'] | undefined) => (media ?? []).map(({ data: _data, ...rest }) => rest);

function sectionsOf(pkg: LoomworkPackage): Record<string, ManifestSection> {
  const out: Record<string, ManifestSection> = {};
  for (const kind of CONTENT_KINDS) {
    const list = kind === 'media' ? mediaIndex(pkg.media) : (pkg[kind] ?? []);
    out[kind] = section(list, list.length);
  }
  if (pkg.site !== undefined) out.site = section(pkg.site, 1);
  // Spec 079: the component library
  if (pkg.components !== undefined) out.components = section(pkg.components, pkg.components.length);
  // Spec 075: documentation workspaces and their versions
  if (pkg.docs !== undefined) out.docs = section(pkg.docs, pkg.docs.length);
  // Sections only a complete package has (spec 064): counted in items a person would recognise
  if (pkg.history !== undefined) {
    out.history = section(pkg.history, ['pages', 'posts', 'collection_items'].reduce((n, k) => n + ((pkg.history as unknown as Record<string, Array<{ versions?: unknown[] }>>)[k] ?? []).reduce((m, i) => m + (i.versions?.length ?? 0), 0), 0));
  }
  if (pkg.schedules !== undefined) out.schedules = section(pkg.schedules, pkg.schedules.length);
  if (pkg.settings !== undefined) out.settings = section(pkg.settings, 1);
  if (pkg.integrations !== undefined) {
    out.integrations = section(pkg.integrations, (pkg.integrations.webhooks?.length ?? 0) + (pkg.integrations.payment_providers?.length ?? 0) + (pkg.integrations.hook_gates?.length ?? 0));
  }
  // Encrypted sections (spec 064 §5): the checksum is over the ciphertext, so damage shows without the password
  for (const [name, envelope] of Object.entries(pkg.encrypted ?? {})) {
    if (envelope && typeof envelope === 'object') out[name] = section(envelope, Number.isInteger(envelope.items) ? envelope.items : 0);
  }
  return out;
}

const mediaFiles = (pkg: LoomworkPackage) =>
  (pkg.media ?? []).filter((m) => typeof m.data === 'string').map((m) => {
    const bytes = Buffer.from(m.data!, 'base64');
    return { ref: m.ref, bytes: bytes.length, sha256: sha256(bytes) };
  });

const manifestDigest = (m: Omit<PackageManifest, 'package_sha256'>) => sha256(canonicalJson(m));

/** Turn a package into a version 2 package with its manifest. The content is not changed. */
export function sealPackage(
  pkg: LoomworkPackage,
  source: { environmentId?: string | null; tenantId?: string | null; installation?: string; encryption?: PackageEncryption }
): LoomworkPackage {
  const body: Omit<PackageManifest, 'package_sha256'> = {
    created_at: pkg.exported_at,
    source: {
      name: pkg.source.name,
      slug: pkg.source.slug,
      ...(source.environmentId !== undefined && { environment_id: source.environmentId }),
      ...(source.tenantId && { tenant_id: source.tenantId }),
      ...(source.installation && { installation: source.installation }),
    },
    sections: sectionsOf(pkg),
    media: mediaFiles(pkg),
    not_included: NOT_INCLUDED,
    ...(source.encryption && { encryption: source.encryption }),
  };
  return { ...pkg, version: PACKAGE_VERSION, manifest: { ...body, package_sha256: manifestDigest(body) } };
}

/**
 * A package without its manifest: version 1, which is imported unchecked. This is how a package is edited by
 * hand or built by a tool: an edited version 2 package no longer matches its checksums and is refused.
 */
export function unsealPackage(pkg: LoomworkPackage): LoomworkPackage {
  const { manifest: _manifest, ...rest } = pkg;
  return { ...rest, version: 1 };
}

/** Check a package against its manifest. Changes nothing. */
export function verifyPackage(pkg: LoomworkPackage): VerifyReport {
  const version = Number(pkg.version);
  if (version === 1) {
    return { ok: true, verifiable: false, version, manifest_ok: true, sections: [], media: { files: 0, checked: 0, damaged: [] }, damaged: [] };
  }
  const manifest = pkg.manifest;
  if (!manifest || typeof manifest !== 'object' || !manifest.sections || typeof manifest.sections !== 'object') {
    return { ok: false, verifiable: false, version, manifest_ok: false, sections: [], media: { files: 0, checked: 0, damaged: [] }, damaged: ['manifest'] };
  }

  const { package_sha256, ...body } = manifest;
  const manifestOk = typeof package_sha256 === 'string' && manifestDigest(body) === package_sha256;

  const actual = sectionsOf(pkg);
  const sections: VerifyReport['sections'] = [];
  for (const [name, expected] of Object.entries(manifest.sections)) {
    const value = (pkg as unknown as Record<string, unknown>)[name];
    const single = name === 'site' || (EXTRA_SECTIONS as readonly string[]).includes(name);
    const sealed = (ENCRYPTED_SECTIONS as readonly string[]).includes(name);
    const present = sealed ? !!pkg.encrypted?.[name] : single ? value !== undefined && value !== null : Array.isArray(value);
    const now = actual[name];
    const status = !present || !now ? 'missing' : now.sha256 === expected.sha256 ? 'ok' : 'mismatch';
    sections.push({ name, items: expected.items, status });
  }
  // A section the package has but the manifest does not list was added after it was sealed
  for (const name of Object.keys(actual)) {
    if (!(name in manifest.sections) && actual[name]!.items > 0) sections.push({ name, items: actual[name]!.items, status: 'mismatch' });
  }

  const byRef = new Map((pkg.media ?? []).map((m) => [m.ref, m]));
  const damagedFiles: string[] = [];
  for (const expected of manifest.media ?? []) {
    const entry = byRef.get(expected.ref);
    const data = typeof entry?.data === 'string' ? Buffer.from(entry.data, 'base64') : null;
    if (!data || data.length !== expected.bytes || sha256(data) !== expected.sha256) damagedFiles.push(entry?.filename ?? expected.ref);
  }

  const damaged = sections.filter((s) => s.status !== 'ok').map((s) => s.name);
  return {
    ok: manifestOk && damaged.length === 0 && damagedFiles.length === 0,
    verifiable: true,
    version,
    manifest_ok: manifestOk,
    sections,
    media: { files: (manifest.media ?? []).length, checked: (manifest.media ?? []).length, damaged: damagedFiles },
    damaged,
  };
}
