/**
 * Refusing content that does not fit its page type or collection (spec 079, 4.5).
 *
 * - Every save: a field the type does not have. Not one that was stored before the type lost it.
 * - Whatever goes live: everything `problemsOf` finds. A draft may be incomplete.
 *
 * Callers ask before they write anything, for all languages at once: a refusal has changed nothing.
 */
import { checkContent, type ContentProblem, type ContentSchema } from '@loomwork-cms/forms';
import type { ContentType } from '@prisma/client';
import { isLocalizedFields } from '../localization/localization.types.js';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { BUILT_IN, problemsOf, type TypedKind } from './validate.js';

type Fields = Record<string, unknown>;
type Found = ContentProblem & { locale?: string; /** In a package: which item */ item?: string };

const NAMED = 5;
/** Enough to work through; an import can have thousands */
const LISTED = 200;

/** For people: the first few problems, with where they are when that is not the field itself */
export function describeProblems(problems: Found[]): string {
  const where = (p: Found) => [p.item, /[.[]/.test(p.path) ? p.path : null].filter(Boolean).join(' ');
  const named = problems.slice(0, NAMED).map((p) => (where(p) ? `${where(p)}: ${p.message}` : p.message));
  return named.join('; ') + (problems.length > NAMED ? `; and ${problems.length - NAMED} more` : '');
}

export class ContentRefusedError extends ApiError {
  constructor(what: string, problems: Found[]) {
    super({ status: 422, code: 'CONTENT_INVALID', message: `${what}: ${describeProblems(problems)}`, details: { problems: problems.slice(0, LISTED), problem_count: problems.length } });
    this.name = 'ContentRefusedError';
  }
}

const unknownIn = (kind: TypedKind, schema: unknown, fields: Fields, stored: Fields | undefined): ContentProblem[] =>
  checkContent(fields, schema as ContentSchema, { builtIn: BUILT_IN[kind], ...(stored && { stored }) }).filter((p) => p.code === 'unknown_field');

/** Throws when a hook's change to the fields of a save adds one the type does not have. */
export function assertNothingUnknownAdded(kind: TypedKind | 'post', schema: unknown, before: unknown, after: unknown): void {
  if (kind === 'post' || !schema || !after || typeof after !== 'object') return;
  const was = (before ?? {}) as Fields;
  const now = after as Fields;
  const pairs = isLocalizedFields(now) ? Object.entries(now).map(([l, f]) => [f, (was[l] ?? {}) as Fields] as const) : [[now, was] as const];
  const problems = pairs.flatMap(([fields, stored]) => unknownIn(kind, schema, fields, stored));
  if (problems.length) throw new Error(describeProblems(problems));
}

/** Throws when these versions, one per language, may not be written. `stored`: the text each one replaces. */
export async function assertFits(
  organizationId: string, kind: TypedKind, schema: unknown,
  versions: Array<{ locale: string; fields: Fields; stored?: Fields | undefined }>, live: boolean
): Promise<void> {
  // A page without a type takes any fields
  if (!schema) return;
  const each = live
    ? await problemsOf(organizationId, versions.map((v) => ({ kind, schema, fields: v.fields, stored: v.stored })))
    : versions.map((v) => unknownIn(kind, schema, v.fields, v.stored));
  const problems = each.flatMap((found, i) => found.map((p) => ({ locale: versions[i]!.locale, ...p })));
  if (problems.length) throw new ContentRefusedError(live ? 'Not published' : 'Not saved', problems);
}

/**
 * Throws when an item may not go live as it is stored. `newest`: Publish, which puts the newest text of every
 * language live. `delivered`: a schedule, which switches the item on: visitors get the text that was published
 * last, whatever draft waits over it.
 */
export async function assertItemFits(organizationId: string, type: ContentType, id: string, goesLive: 'newest' | 'delivered'): Promise<void> {
  if (type === 'POST') return;
  const versions = { select: { locale: true, fields: true, isDraft: true }, orderBy: { versionNumber: 'desc' as const } };
  const where = { id, organizationId, deletedAt: null };
  const found =
    type === 'PAGE'
      ? await prisma.page.findFirst({ where, select: { status: true, pageType: { select: { schema: true } }, versions } })
      : await prisma.collectionItem.findFirst({ where, select: { status: true, collection: { select: { schema: true } }, versions } });
  if (!found) return;
  const schema = 'pageType' in found ? found.pageType?.schema : found.collection.schema;
  const published = found.versions.filter((v) => !v.isDraft);
  const rows = goesLive === 'delivered' && published.length ? published : found.versions;
  const newest = [...new Map([...rows].reverse().map((v) => [v.locale, v])).values()]
    // What is live already is not published again
    .filter((v) => goesLive === 'delivered' || v.isDraft || found.status !== 'PUBLISHED')
    .map((v) => ({ locale: v.locale, fields: (v.fields ?? {}) as Fields, stored: (v.fields ?? {}) as Fields }));
  await assertFits(organizationId, type === 'PAGE' ? 'page' : 'collection_item', schema, newest, true);
}
