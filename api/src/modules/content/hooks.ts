/**
 * Hooks around content writes (spec 067). The three content services call these, so every way of writing
 * content goes through them: the routes, bulk operations, a review's final approval, a duplicate.
 */
import type { ZodObject, ZodRawShape } from 'zod';
import { contentHookEvent, runAfter, runBefore, checkedInput, type ContentHookAction, type ContentHookResource } from '../../shared/hooks/index.js';
import { createPageSchema, updatePageSchema } from '../pages/pages.schemas.js';
import { createPostSchema, updatePostSchema } from '../posts/posts.schemas.js';
import { createItemSchema, updateItemSchema } from '../collections/collections.schemas.js';
import { prisma } from '../../shared/database/client.js';
import { parseSeoInput } from '../seo/seo-write.js';
import { hasHookSources } from '../../shared/hooks/runner.js';
import { assertNothingUnknownAdded } from '../content-model/enforce.js';

/** What a hook may never change: where an item lives, what state it is in, and who may read it (spec 073) */
const PROTECTED = ['slug', 'page_type', 'key', 'locale', 'status', 'author', 'access'] as const;

const SCHEMAS: Record<ContentHookResource, { create: ZodObject<ZodRawShape>; update: ZodObject<ZodRawShape> }> = {
  page: { create: createPageSchema, update: updatePageSchema },
  post: { create: createPostSchema, update: updatePostSchema },
  collection_item: { create: createItemSchema, update: updateItemSchema },
};

export type ContentTarget = { type: ContentHookResource; id?: string; slug?: string; page_type?: string | null; collection?: string; item?: number };

/**
 * Before a create or an update: transforms may change the input, gates may refuse (throws 422). Returns the
 * input to write. A changed input is parsed by the route's own schema, strictly (a key the API does not know is
 * refused, not dropped), and may not change identity or state.
 */
export async function beforeContentWrite<I extends object>(resource: ContentHookResource, action: 'create' | 'update', organizationId: string, target: ContentTarget, input: I): Promise<I> {
  const strict = SCHEMAS[resource][action].strict();
  const parse = (value: unknown) => {
    const parsed = strict.parse(value) as Record<string, unknown>;
    // Search settings are validated by the service after this point: a hook's bad value must be dropped here,
    // not fail the person's request there
    if (parsed.seo !== undefined) parseSeoInput(parsed.seo);
    return parsed;
  };
  // What the route accepted parses again as it is. An internal caller's input that does not is shown to gates
  // without an input, and no hook can change it.
  let normal: Record<string, unknown> | null;
  try {
    normal = parse(input);
  } catch {
    normal = null;
  }
  if (!normal) {
    // Gates still decide, but without the input, and transforms cannot run: say so rather than be silent
    console.warn(`Hooks: the input of ${contentHookEvent(resource, 'before', action)} did not pass the route's schema, so hooks were not shown it`);
    await runBefore({ event: contentHookEvent(resource, 'before', action), organizationId, target });
    return input;
  }
  const original = normal;
  // Spec 079: a field its type does not have would be refused later, and that would fail the person's request
  // for what a hook did. So a hook's change that adds one is dropped here, like any other bad change
  const schema = hasHookSources() ? await typeSchemaOf(organizationId, resource, target) : null;
  const parseChange = (value: unknown) => {
    const parsed = parse(value);
    assertNothingUnknownAdded(resource, schema, original.fields, parsed.fields);
    return parsed;
  };
  const out = await runBefore({
    event: contentHookEvent(resource, 'before', action),
    organizationId,
    target,
    input: original,
    check: (candidate) => checkedInput(original, candidate, parseChange, PROTECTED),
  });
  // Unchanged: hand back the caller's own object
  return out === original ? input : (out as I);
}

/**
 * Before a publish, an unpublish or a delete: gates only. A gate is shown what it is deciding about, read-only:
 * `current` (what is stored now, in the language being written) and `input` (what the write that causes this
 * sends, when there is one). What goes live is `current` with `input` on top.
 */
export async function beforeContentAction(
  resource: ContentHookResource,
  action: Exclude<ContentHookAction, 'create' | 'update'>,
  organizationId: string,
  target: ContentTarget,
  write?: object
): Promise<void> {
  const event = contentHookEvent(resource, 'before', action);
  if (!hasHookSources()) return;
  const locale = write && typeof (write as { locale?: unknown }).locale === 'string' ? (write as { locale: string }).locale : undefined;
  const current = target.id ? await currentContent(organizationId, resource, target.id, locale) : null;
  await runBefore({ event, organizationId, target, extra: { current, ...(write && { input: write }) } });
}

async function typeSchemaOf(organizationId: string, resource: ContentHookResource, target: ContentTarget): Promise<unknown> {
  if (resource === 'page' && target.page_type) return (await prisma.pageType.findFirst({ where: { organizationId, slug: target.page_type }, select: { schema: true } }))?.schema ?? null;
  if (resource === 'collection_item' && target.collection) return (await prisma.collection.findFirst({ where: { organizationId, key: target.collection }, select: { schema: true } }))?.schema ?? null;
  return null;
}

/** The newest stored version of an item, in one language (the newest of any when none is given) */
async function currentContent(organizationId: string, resource: ContentHookResource, id: string, locale?: string): Promise<Record<string, unknown> | null> {
  const newest = { orderBy: { versionNumber: 'desc' as const } };
  if (resource === 'page') {
    const v = await prisma.pageVersion.findFirst({ where: { pageId: id, page: { organizationId }, ...(locale && { locale }) }, ...newest, select: { locale: true, fields: true } });
    return v ? { locale: v.locale, fields: v.fields } : null;
  }
  if (resource === 'collection_item') {
    const v = await prisma.collectionItemVersion.findFirst({ where: { collectionItemId: id, collectionItem: { organizationId }, ...(locale && { locale }) }, ...newest, select: { locale: true, fields: true } });
    return v ? { locale: v.locale, fields: v.fields } : null;
  }
  const v = await prisma.postVersion.findFirst({ where: { postId: id, post: { organizationId }, ...(locale && { locale }) }, ...newest, select: { locale: true, title: true, body: true, summary: true } });
  return v ? { locale: v.locale, title: v.title, body: v.body, summary: v.summary } : null;
}

/**
 * A change to an item that does not go through the item's own update (a bulk change of a post's tags, categories
 * or author; a version restored as published). Gates decide; `input` says what changes, read-only.
 */
export async function gateContentChange(resource: ContentHookResource, action: 'update' | 'publish', organizationId: string, target: ContentTarget, input: Record<string, unknown>): Promise<void> {
  if (!hasHookSources()) return;
  const current = action === 'publish' && target.id ? await currentContent(organizationId, resource, target.id, typeof input.locale === 'string' ? input.locale : undefined) : undefined;
  await runBefore({ event: contentHookEvent(resource, 'before', action), organizationId, target, extra: { ...(current !== undefined && { current }), input } });
}

const running = new Set<Promise<void>>();

/** After a write: tells the announce hooks. Not waited for, and never fails the write. */
export function afterContent(resource: ContentHookResource, actions: ContentHookAction[], organizationId: string, target: ContentTarget, input?: object): void {
  for (const action of actions) {
    const done = runAfter({ event: contentHookEvent(resource, 'after', action), organizationId, target, ...(input && (action === 'create' || action === 'update') && { input: input as Record<string, unknown> }) }).finally(() => running.delete(done));
    running.add(done);
  }
}

/** Resolves when every announce hook that was started has finished (tests, shutdown) */
export async function contentHooksIdle(): Promise<void> {
  while (running.size) await Promise.all([...running]);
}

const POST_CONTENT = ['title', 'body', 'summary', 'featured_image', 'featured_image_alt', 'seo_title', 'meta_description', 'seo'] as const;

/** Whether a write changes content (not only status), by the same rule each service uses */
function touchesContent(resource: ContentHookResource, input: Record<string, unknown>): boolean {
  const keys: readonly string[] = resource === 'post' ? POST_CONTENT : ['fields', 'seo'];
  return keys.some((k) => input[k] !== undefined);
}

/**
 * What a write does to what is live, as hook actions. It follows what the services actually do, not the status
 * word in the request:
 *  - `publish`: the write puts content live. Publishing a draft, and also any change to an item that is live
 *    (a write with status `published`, or with no status on a published item), because that content goes live
 *    too. A gate on `before_publish` therefore sees everything before it is public.
 *  - `unpublish`: a published item stops being live (status `draft` and nothing else).
 *  - neither: a draft saved on top of a live item (status `draft` with content). The item stays as it is.
 */
export function statusActions(resource: ContentHookResource, existing: 'draft' | 'published' | undefined, input: object): Array<'publish' | 'unpublish'> {
  const write = input as Record<string, unknown>;
  const status = write.status === 'published' || write.status === 'draft' ? write.status : undefined;
  if (existing === undefined) return status === 'published' ? ['publish'] : [];
  const touched = touchesContent(resource, write);
  if (status === 'draft') return existing === 'published' && !touched ? ['unpublish'] : [];
  return (status ?? existing) === 'published' ? ['publish'] : [];
}

/**
 * The item a write is about, if it exists: its id and status, which decide whether an update also publishes or
 * unpublishes. Not looked up at all when no hook could run.
 */
export async function existingContent(
  organizationId: string,
  resource: ContentHookResource,
  key: { slug?: string; collection?: string; item?: number }
): Promise<{ id: string; status: 'draft' | 'published' } | null> {
  if (!hasHookSources()) return null;
  const row =
    resource === 'page'
      ? await prisma.page.findFirst({ where: { organizationId, slug: key.slug!, deletedAt: null }, select: { id: true, status: true } })
      : resource === 'post'
        ? await prisma.post.findFirst({ where: { organizationId, slug: key.slug!, deletedAt: null }, select: { id: true, status: true } })
        : await prisma.collectionItem.findFirst({ where: { organizationId, numericId: key.item!, deletedAt: null, collection: { key: key.collection! } }, select: { id: true, status: true } });
  return row ? { id: row.id, status: row.status === 'PUBLISHED' ? 'published' : 'draft' } : null;
}
