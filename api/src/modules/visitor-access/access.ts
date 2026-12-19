/**
 * Who may read an item (spec 073). One place builds the condition every delivery read adds to its query, so that
 * "restricted and not for this visitor" is the same as "not there" everywhere: by address, in lists and counts,
 * in search, in references.
 *
 * The visitor's tags come from the request (its verified claims). Outside a request, and for a request without
 * claims, there are none: the condition then lets public items through and nothing else. A caller has to ask
 * for more (`preview`), it never gets more by forgetting something.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type AccessMode } from '@prisma/client';
import { z } from 'zod';
import { currentHookRequest } from '../../shared/hooks/context.js';
import { ACCESS_TAG } from './claims.js';

export const MAX_ITEM_TAGS = 20;

export interface ContentAccess {
  mode: 'public' | 'restricted';
  tags: string[];
}

/** `access` in the body of a create or an update */
export const accessInputSchema = z
  .object({
    mode: z.enum(['public', 'restricted']),
    tags: z
      .array(z.string().regex(ACCESS_TAG, 'A tag is lower-case letters, digits, "-" and "_", at most 50 long, starting with a letter or digit'))
      .max(MAX_ITEM_TAGS, `At most ${MAX_ITEM_TAGS} tags`)
      .optional(),
  })
  .strict();
export type AccessInput = z.infer<typeof accessInputSchema>;

/** The columns for an `access` input. Nothing when the input leaves access out: an update then changes nothing. */
export function accessColumns(input: AccessInput | undefined | null): { accessMode?: AccessMode; accessTags?: string[] } {
  if (!input) return {};
  return {
    accessMode: input.mode === 'restricted' ? 'RESTRICTED' : 'PUBLIC',
    // Without `tags` an update keeps the tags there are (opening an item and restricting it again keeps its list)
    ...(input.tags !== undefined && { accessTags: [...new Set(input.tags)] }),
  };
}

/**
 * True for an update that says who may read the item and nothing about its content. Such a save must not make a
 * version: the update services treat any save as a save of content, and would publish a draft that is waiting.
 * (`locale` is not content: the route schemas fill it in.)
 */
export function accessOnly(input: Record<string, unknown>): boolean {
  if (input.access === undefined || input.access === null) return false;
  return Object.entries(input).every(([key, value]) => key === 'access' || key === 'locale' || key === 'base_version' || value === undefined);
}

export function accessOf(row: { accessMode?: AccessMode | null; accessTags?: string[] | null }): ContentAccess {
  return { mode: row.accessMode === 'RESTRICTED' ? 'restricted' : 'public', tags: [...(row.accessTags ?? [])] };
}

export const isRestricted = (row: { accessMode?: AccessMode | null }): boolean => row.accessMode === 'RESTRICTED';

// ---------------------------------------------------------------------------------------------------------------
// The reader

const override = new AsyncLocalStorage<{ tags: string[] }>();

/** For work that has no request (a test, a job that reads on a visitor's behalf) */
export function runAsVisitor<T>(tags: string[], body: () => Promise<T>): Promise<T> {
  return override.run({ tags: [...tags] }, body);
}

/** The access tags of whoever this read is for. Empty unless the request carried valid visitor claims. */
export function visitorTags(): string[] {
  const set = override.getStore();
  if (set) return set.tags;
  return currentHookRequest()?.visitor?.tags ?? [];
}

type AccessWhere = { accessMode: 'PUBLIC' } | { OR: [{ accessMode: 'PUBLIC' }, { accessTags: { hasSome: string[] } }] };

/** Public items only, whoever asks: for what is written for crawlers and caches (feeds, sitemaps, llms.txt, share cards). */
export const PUBLIC_ONLY = { accessMode: 'PUBLIC' } as const;

function condition(tags: string[]): AccessWhere {
  return tags.length ? { OR: [{ accessMode: 'PUBLIC' }, { accessTags: { hasSome: tags } }] } : { accessMode: 'PUBLIC' };
}

/**
 * Adds the access condition to a `where` of a page, post or collection item query. `preview` (a write key with
 * `preview=1`) sees everything. The condition goes into `AND`, so it cannot replace or be replaced by an `OR`
 * the query has of its own.
 */
export function visibleTo<W extends { AND?: unknown }>(where: W, preview: boolean): W {
  if (preview) return where;
  const existing = where.AND === undefined ? [] : Array.isArray(where.AND) ? (where.AND as unknown[]) : [where.AND];
  return { ...where, AND: [...existing, condition(visitorTags())] };
}

/** As `visibleTo`, for a `where` that is built up by assignment */
export function restrictTo(where: { AND?: unknown }, preview: boolean): void {
  if (preview) return;
  where.AND = (visibleTo(where, preview) as { AND: unknown }).AND;
}

/** The same condition for a filter on a related item (`posts: { where: … }`, `post: { … }`), to spread in */
export function visibleRelated(preview = false): { AND?: [AccessWhere] } {
  return preview ? {} : { AND: [condition(visitorTags())] };
}

/** The same condition as SQL, for raw queries: `AND (alias."accessMode" = 'PUBLIC' OR alias."accessTags" && $tags)` */
export function visibleSql(alias: string, preview: boolean): Prisma.Sql {
  if (preview) return Prisma.empty;
  if (!/^[a-z]{1,8}$/.test(alias)) throw new Error('A table alias');
  const column = (name: string) => Prisma.raw(`${alias}."${name}"`);
  const tags = visitorTags();
  return tags.length
    ? Prisma.sql`AND (${column('accessMode')} = 'PUBLIC' OR ${column('accessTags')} && ${tags}::text[])`
    : Prisma.sql`AND ${column('accessMode')} = 'PUBLIC'`;
}

/** Whether a loaded row may be shown to this read (for code that already has the row) */
export function mayRead(row: { accessMode?: AccessMode | null; accessTags?: string[] | null }, preview: boolean): boolean {
  if (preview || row.accessMode !== 'RESTRICTED') return true;
  const tags = visitorTags();
  return (row.accessTags ?? []).some((tag) => tags.includes(tag));
}

/**
 * For counts shown beside the content model (`item_count`, `page_count`): a read key is told how many it could
 * list, not how many exist. A write key manages content and gets the full count (`true`).
 */
export function countableBy(tokenType: string | undefined): true | { where: { status: 'PUBLISHED'; deletedAt: null; AND?: [AccessWhere] } } {
  if (tokenType === 'WRITE') return true;
  return { where: { status: 'PUBLISHED', deletedAt: null, ...visibleRelated() } };
}
