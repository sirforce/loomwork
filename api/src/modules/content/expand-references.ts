/**
 * Schema-aware reference expansion for delivery responses.
 *
 * Walks fields using the page type / collection schema (including components,
 * component pickers and repeaters) and replaces references with the content
 * they point at:
 *   - page references ("/v2/pages/<type>/<slug>/") -> { slug, page_type, title, fields }
 *   - collection references (numeric item ids)     -> { meta: { id, collection, locale }, ...fields }
 *
 * `levels` counts reference hops: levels=1 leaves references alone, levels=2
 * expands one hop, and so on (max 5). Page paths are also expanded where no
 * schema describes a field, as before.
 */
import { prisma } from '../../shared/database/client.js';
import { visibleRelated } from '../visitor-access/access.js';
import { hasRestrictedTargets, hideRestrictedReferencesIn } from './hide-references.js';

type FieldDef = {
  key?: unknown;
  type?: unknown;
  reference_type?: unknown;
  collection_key?: unknown;
  component?: unknown;
  fields?: FieldDef[];
};
interface SchemaLike {
  fields?: FieldDef[];
  components?: Record<string, { fields?: FieldDef[] }>;
}

export interface ExpandOptions {
  organizationId: string;
  locale: string;
  defaultLocale?: string | undefined;
  preview: boolean;
  /**
   * Max number of expanded reference nodes (page or collection item payloads) written into the
   * response for this request. Further references are left as the original path / id. Default 200.
   */
  maxNodes?: number;
}

/** Default and hard ceiling for {@link ExpandOptions.maxNodes}. */
export const DEFAULT_EXPAND_NODE_BUDGET = 200;
export const MAX_EXPAND_NODE_BUDGET = 500;

const PAGE_PATH = /^\/v2\/pages\/([^/]+)\/([^/]+)\/$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export class ReferenceExpander {
  private pageCache = new Map<string, Promise<{ data: Record<string, unknown>; schema: unknown } | null>>();
  private itemCache = new Map<string, Promise<{ data: Record<string, unknown>; schema: unknown } | null>>();
  /** Distinct references already written into the output (dedupe across parallel array entries). */
  private expanded = new Map<string, Record<string, unknown> | null>();
  private nodesWritten = 0;
  /** Asked once per request: an environment with no restricted content pays one query, not one per node */
  private restricted: Promise<boolean> | null = null;
  private async clean(fields: Record<string, unknown>, schema: unknown): Promise<Record<string, unknown>> {
    if (this.opts.preview) return fields;
    this.restricted ??= hasRestrictedTargets(this.opts.organizationId);
    return (await this.restricted) ? hideRestrictedReferencesIn(this.opts.organizationId, fields, schema, false) : fields;
  }
  private readonly nodeBudget: number;

  constructor(private opts: ExpandOptions) {
    this.nodeBudget = Math.min(Math.max(opts.maxNodes ?? DEFAULT_EXPAND_NODE_BUDGET, 1), MAX_EXPAND_NODE_BUDGET);
  }

  /** Expand references in fields for the given number of levels (1 = none). */
  async expand(fields: Record<string, unknown>, schema: unknown, levels: number): Promise<Record<string, unknown>> {
    const hops = Math.min(Math.max(levels, 1), 5) - 1;
    if (hops <= 0) return fields;
    const s = (schema ?? {}) as SchemaLike;
    return this.object(fields, s.fields ?? null, s, hops, new Set());
  }

  private takeNode(ref: string, built: Record<string, unknown> | null): Record<string, unknown> | null {
    if (this.expanded.has(ref)) return this.expanded.get(ref) ?? null;
    if (built === null) {
      this.expanded.set(ref, null);
      return null;
    }
    if (this.nodesWritten >= this.nodeBudget) {
      // Over budget: leave the original reference in place (caller keeps the path / id)
      return null;
    }
    this.nodesWritten += 1;
    this.expanded.set(ref, built);
    return built;
  }

  private async object(
    obj: Record<string, unknown>,
    defs: FieldDef[] | null,
    schema: SchemaLike,
    hops: number,
    seen: Set<string>
  ): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      const def = defs?.find((d) => d.key === key);
      out[key] = def ? await this.value(value, def, schema, hops, seen) : await this.untyped(value, schema, hops, seen);
    }
    return out;
  }

  /** No schema for this value: expand page paths, walk into objects and arrays. */
  private async untyped(value: unknown, schema: SchemaLike, hops: number, seen: Set<string>): Promise<unknown> {
    if (typeof value === 'string' && PAGE_PATH.test(value)) return (await this.page(value, hops, seen)) ?? value;
    if (Array.isArray(value)) return Promise.all(value.map((v) => this.untyped(v, schema, hops, seen)));
    if (isObject(value)) return this.object(value, null, schema, hops, seen);
    return value;
  }

  private async value(value: unknown, def: FieldDef, schema: SchemaLike, hops: number, seen: Set<string>): Promise<unknown> {
    const each = (fn: (v: unknown) => Promise<unknown>) => (Array.isArray(value) ? Promise.all(value.map(fn)) : fn(value));
    switch (def.type) {
      case 'reference':
        if (def.reference_type === 'collection') {
          const key = String(def.collection_key ?? '');
          return each(async (v) => (typeof v === 'number' ? ((await this.item(key, v, hops, seen)) ?? v) : v));
        }
        return each(async (v) => (typeof v === 'string' && PAGE_PATH.test(v) ? ((await this.page(v, hops, seen)) ?? v) : v));
      case 'repeater':
        return Array.isArray(value)
          ? Promise.all(value.map((row) => (isObject(row) ? this.object(row, def.fields ?? [], schema, hops, seen) : row)))
          : value;
      case 'component': {
        const fields = (typeof def.component === 'string' ? schema.components?.[def.component]?.fields : undefined) ?? def.fields ?? [];
        return isObject(value) ? this.object(value, fields, schema, hops, seen) : value;
      }
      case 'component_picker':
        return Array.isArray(value)
          ? Promise.all(
              value.map(async (entry) => {
                if (!isObject(entry) || typeof entry.type !== 'string' || !isObject(entry.fields)) return entry;
                const fields = schema.components?.[entry.type]?.fields ?? [];
                return { ...entry, fields: await this.object(entry.fields, fields, schema, hops, seen) };
              })
            )
          : value;
      default:
        return value;
    }
  }

  private async page(path: string, hops: number, seen: Set<string>): Promise<Record<string, unknown> | null> {
    if (seen.has(path)) return null; // cycle
    // Same distinct reference already expanded in this request: reuse (no second budget hit)
    if (this.expanded.has(path)) return this.expanded.get(path) ?? null;
    if (this.nodesWritten >= this.nodeBudget) return null;

    const loaded = await this.loadPage(path);
    if (!loaded) return this.takeNode(path, null);
    const result: Record<string, unknown> = { ...loaded.data };
    if (hops > 1) {
      const s = (loaded.schema ?? {}) as SchemaLike;
      result.fields = await this.object(
        result.fields as Record<string, unknown>,
        s.fields ?? null,
        s,
        hops - 1,
        new Set([...seen, path])
      );
    }
    return this.takeNode(path, result);
  }

  private async item(collectionKey: string, id: number, hops: number, seen: Set<string>): Promise<Record<string, unknown> | null> {
    const ref = `${collectionKey}#${id}`;
    if (seen.has(ref)) return null;
    if (this.expanded.has(ref)) return this.expanded.get(ref) ?? null;
    if (this.nodesWritten >= this.nodeBudget) return null;

    const loaded = await this.loadItem(collectionKey, id);
    if (!loaded) return this.takeNode(ref, null);
    let result: Record<string, unknown>;
    if (hops <= 1) {
      result = { ...loaded.data };
    } else {
      const s = (loaded.schema ?? {}) as SchemaLike;
      const { meta, ...fields } = loaded.data;
      const expanded = await this.object(fields, s.fields ?? null, s, hops - 1, new Set([...seen, ref]));
      result = { meta, ...expanded };
    }
    return this.takeNode(ref, result);
  }

  private versionFilter() {
    const locales = [...new Set([this.opts.locale, this.opts.defaultLocale ?? this.opts.locale])];
    return { locale: { in: locales }, ...(this.opts.preview ? {} : { isDraft: false }) };
  }

  private pickVersion<V extends { locale: string }>(versions: V[]): V | undefined {
    return versions.find((v) => v.locale === this.opts.locale) ?? versions[0];
  }

  private loadPage(path: string) {
    if (!this.pageCache.has(path)) {
      this.pageCache.set(path, (async () => {
        const [, type, slug] = path.match(PAGE_PATH)!;
        const page = await prisma.page.findFirst({
          where: {
            organizationId: this.opts.organizationId,
            slug: slug!,
            deletedAt: null,
            ...(type === '*' ? { pageTypeId: null } : { pageType: { slug: type! } }),
            // Spec 075: a doc page has no address as a page, so a reference cannot reach one
            docVersionId: null,
            ...(this.opts.preview ? {} : { status: 'PUBLISHED' as const }),
            // Spec 073: never embed what this reader may not see
            ...visibleRelated(this.opts.preview),
          },
          include: { pageType: true, versions: { where: this.versionFilter(), orderBy: { versionNumber: 'desc' } } },
        });
        const version = page && this.pickVersion(page.versions);
        if (!page || !version) return null;
        return {
          data: {
            slug: page.slug,
            page_type: page.pageType?.slug ?? null,
            title: version.title,
            locale: version.locale,
            // Its own references to restricted items go before it is embedded, whatever the depth left
            fields: await this.clean((version.fields ?? {}) as Record<string, unknown>, page.pageType?.schema ?? null),
          },
          schema: page.pageType?.schema ?? null,
        };
      })());
    }
    return this.pageCache.get(path)!;
  }

  private loadItem(collectionKey: string, id: number) {
    const key = `${collectionKey}#${id}`;
    if (!this.itemCache.has(key)) {
      this.itemCache.set(key, (async () => {
        const item = await prisma.collectionItem.findFirst({
          where: {
            organizationId: this.opts.organizationId,
            numericId: id,
            deletedAt: null,
            collection: { key: collectionKey },
            ...(this.opts.preview ? {} : { status: 'PUBLISHED' as const }),
            ...visibleRelated(this.opts.preview),
          },
          include: { collection: true, versions: { where: this.versionFilter(), orderBy: { versionNumber: 'desc' } } },
        });
        const version = item && this.pickVersion(item.versions);
        if (!item || !version) return null;
        return {
          data: {
            meta: { id: item.numericId, collection: collectionKey, locale: version.locale },
            ...(await this.clean((version.fields ?? {}) as Record<string, unknown>, item.collection.schema)),
          },
          schema: item.collection.schema,
        };
      })());
    }
    return this.itemCache.get(key)!;
  }
}
