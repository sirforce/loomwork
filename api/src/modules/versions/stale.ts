/**
 * Stale-draft protection (spec 076). A save says which version it started from (`base_version`); if the item has
 * a newer one in that locale, nothing is written and the answer is 409 with who saved and when.
 *
 * The compare and the write cannot be pulled apart by another save: version numbers are unique per item and
 * locale, so of two saves from one base exactly one is written. The other fails on that constraint, which
 * `guarded` turns into the same 409 (or, for a caller that named no base, into another try on top).
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { currentHookActor } from '../../shared/hooks/context.js';
import { storedActor } from '../../shared/actor/index.js';

export type VersionedKind = 'page' | 'post' | 'collection_item';

/** One number for the locale being written, or one per locale for a write of several */
export const baseVersionSchema = z.union([z.number().int().min(0).max(1_000_000), z.record(z.string().max(35), z.number().int().min(0).max(1_000_000))]);
export type BaseVersion = z.infer<typeof baseVersionSchema>;

export function baseFor(base: BaseVersion | undefined, locale: string): number | undefined {
  if (base === undefined) return undefined;
  if (typeof base === 'number') return base;
  return Object.hasOwn(base, locale) ? base[locale] : undefined;
}

/** Who is saving, as stored on the version. Nothing when there is no one to name (a seed, an old path). */
export function savedByNow(): { savedBy: Prisma.InputJsonValue } | Record<string, never> {
  const actor = currentHookActor();
  if (!actor) return {};
  const stored = storedActor(actor);
  return { savedBy: stored as unknown as Prisma.InputJsonValue };
}

/** Who saved a version, for a reader: what kind of actor and a name to show. Never the id of a key. */
export function savedByView(savedBy: unknown): { type: string; name: string } | null {
  const v = savedBy as { type?: unknown; email?: unknown; label?: unknown } | null;
  if (!v || typeof v.type !== 'string') return null;
  if (v.type === 'admin_user') return { type: 'person', name: typeof v.email === 'string' ? v.email : 'Someone' };
  if (v.type === 'api_key') return { type: 'api_key', name: typeof v.label === 'string' && v.label ? v.label : 'An API key' };
  if (v.type === 'system') return { type: 'system', name: 'Loomwork' };
  return null;
}

interface VersionFacts {
  versionNumber: number;
  createdAt: Date;
  savedBy: unknown;
  changedFields: string[];
}

async function versionsAfter(kind: VersionedKind, itemId: string, locale: string, after: number): Promise<VersionFacts[]> {
  const select = { versionNumber: true, createdAt: true, savedBy: true, changedFields: true } as const;
  const orderBy = { versionNumber: 'desc' } as const;
  const newer = { locale, versionNumber: { gt: after } };
  if (kind === 'page') return prisma.pageVersion.findMany({ where: { pageId: itemId, ...newer }, select, orderBy, take: 200 });
  if (kind === 'post') return prisma.postVersion.findMany({ where: { postId: itemId, ...newer }, select, orderBy, take: 200 });
  return prisma.collectionItemVersion.findMany({ where: { collectionItemId: itemId, ...newer }, select, orderBy, take: 200 });
}

/** The newest version of an item's text in a locale: its number, when and by whom */
export async function versionFacts(kind: VersionedKind, itemId: string, locale: string): Promise<{ version: number; version_saved_at: string | null; version_saved_by: ReturnType<typeof savedByView> }> {
  const [latest] = await versionsAfter(kind, itemId, locale, -1);
  return versionView(latest);
}

export function versionView(latest: Pick<VersionFacts, 'versionNumber' | 'createdAt' | 'savedBy'> | null | undefined) {
  return { version: latest?.versionNumber ?? 0, version_saved_at: latest?.createdAt.toISOString() ?? null, version_saved_by: savedByView(latest?.savedBy) };
}

/** The 409: what the item is at now, who saved and when, and the names (never the values) of what changed since */
async function staleDraft(kind: VersionedKind, itemId: string, locale: string, base: number): Promise<ApiError> {
  const since = await versionsAfter(kind, itemId, locale, base);
  const latest = since[0] ?? (await versionsAfter(kind, itemId, locale, -1))[0];
  const who = savedByView(latest?.savedBy);
  return new ApiError({
    status: 409,
    code: 'STALE_DRAFT',
    message: `${who ? who.name : 'Someone'} saved a newer version while you were editing. Nothing was saved. Review the differences, then save again.`,
    details: {
      locale,
      base_version: base,
      current_version: latest?.versionNumber ?? 0,
      saved_at: latest?.createdAt.toISOString() ?? null,
      saved_by: who,
      changed_fields: [...new Set(since.flatMap((v) => v.changedFields))].slice(0, 200),
    },
  });
}

/** Refuses a save whose base is not the newest version in the locale. No base: no check (the caller overwrites). */
export async function assertFresh(kind: VersionedKind, itemId: string, locale: string, base: BaseVersion | undefined, latest: { versionNumber: number } | null | undefined): Promise<void> {
  const expected = baseFor(base, locale);
  if (expected === undefined) return;
  if ((latest?.versionNumber ?? 0) !== expected) throw await staleDraft(kind, itemId, locale, expected);
}

const lostTheRace = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta?.target ?? '').includes('versionNumber');

/**
 * Runs a save. When another save took the version number this one was about to use: with a base, this save is
 * stale (the next run of `save` finds the newer version and says so); without one, it is tried again on top.
 */
export async function guarded<T>(save: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save();
    } catch (error) {
      if (!lostTheRace(error) || attempt >= 12) throw error;
      // A moment apart, so that several losers do not collide again in step
      await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 15 * attempt)));
    }
  }
}

type SavedListener = (saved: { organizationId: string; kind: VersionedKind; id: string; locale: string; version: number; saved_by: ReturnType<typeof savedByView> }) => void;
let savedListener: SavedListener | null = null;
/** Presence (spec 076 §2) tells an item's open editors that it was saved */
export function onContentSaved(listener: SavedListener | null): void {
  savedListener = listener;
}

/** Tells whoever has the item open of a save that was not made through a content service (a restore, spec 083) */
export function announceSaved(saved: Parameters<SavedListener>[0]): void {
  try {
    savedListener?.(saved);
  } catch {
    // Telling editors is a courtesy; the save is done
  }
}

/**
 * After a save through a route: the newest version of the locale written, for the answer (the caller's next
 * `base_version`), and word of it to whoever has the item open.
 */
export async function savedVersion(organizationId: string, kind: VersionedKind, key: { slug?: string; collection?: string; item?: number }, locale: string): Promise<{ version: number } | Record<string, never>> {
  const select = { versionNumber: true, savedBy: true } as const;
  const orderBy = { versionNumber: 'desc' } as const;
  const row =
    kind === 'page'
      ? await prisma.pageVersion.findFirst({ where: { locale, page: { organizationId, slug: key.slug!, deletedAt: null } }, select: { ...select, pageId: true }, orderBy })
      : kind === 'post'
        ? await prisma.postVersion.findFirst({ where: { locale, post: { organizationId, slug: key.slug!, deletedAt: null } }, select: { ...select, postId: true }, orderBy })
        : await prisma.collectionItemVersion.findFirst({ where: { locale, collectionItem: { organizationId, numericId: key.item!, deletedAt: null, collection: { key: key.collection! } } }, select: { ...select, collectionItemId: true }, orderBy });
  if (!row) return {};
  const id = 'pageId' in row ? row.pageId : 'postId' in row ? row.postId : row.collectionItemId;
  try {
    savedListener?.({ organizationId, kind, id, locale, version: row.versionNumber, saved_by: savedByView(row.savedBy) });
  } catch {
    // Telling editors is a courtesy; the save is done
  }
  return { version: row.versionNumber };
}
