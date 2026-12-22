/**
 * Content held against its page type or collection (spec 079, 4.5).
 *
 * This tells; `enforce.ts` refuses. The rules themselves are in the forms package (`checkContent`), shared with
 * the Admin UI; here is what needs the database: which version to look at, and whether what a reference points
 * at exists.
 *
 * Posts and pages without a type have no schema to be held against.
 */
import { Prisma, type ContentStatus } from '@prisma/client';
import { checkContent, contentReferences, type ContentProblem, type ContentReference, type ContentSchema } from '@loomwork-cms/forms';
import { prisma } from '../../shared/database/client.js';

type Fields = Record<string, unknown>;
export type TypedKind = 'page' | 'collection_item';
export interface Entry {
  kind: TypedKind;
  fields: Fields;
  /** What is saved now, when this is a change to it (see `checkContent`) */
  stored?: Fields | undefined;
  schema: unknown;
}

/** Every page has a title, whether its type lists it or not */
export const BUILT_IN = { page: ['title'], collection_item: [] as string[] };

/** The problems of each entry, in the order given. At most two queries for the whole batch. */
export async function problemsOf(organizationId: string, entries: Entry[], client: Pick<Prisma.TransactionClient, 'page' | 'collectionItem'> = prisma): Promise<ContentProblem[][]> {
  const checked = entries.map((e) => {
    const schema = (e.schema ?? {}) as ContentSchema;
    return { problems: checkContent(e.fields, schema, { builtIn: BUILT_IN[e.kind], ...(e.stored && { stored: e.stored }) }), references: contentReferences(e.fields, schema) };
  });
  const slugs = new Set<string>();
  const ids = new Set<number>();
  for (const { references } of checked) for (const r of references) if (r.kind === 'page') slugs.add(r.slug); else if (r.id > 0 && r.id <= 2_147_483_647) ids.add(r.id);
  const [pages, items] = await Promise.all([
    slugs.size ? client.page.findMany({ where: { organizationId, deletedAt: null, slug: { in: [...slugs] } }, select: { slug: true, pageType: { select: { slug: true } } } }) : [],
    ids.size ? client.collectionItem.findMany({ where: { organizationId, deletedAt: null, numericId: { in: [...ids] } }, select: { numericId: true, collection: { select: { key: true } } } }) : [],
  ]);
  const typeOf = new Map(pages.map((p) => [p.slug, p.pageType?.slug ?? null]));
  const collectionOf = new Map(items.map((i) => [i.numericId, i.collection.key]));

  const target = (r: ContentReference): ContentProblem | null => {
    const found = r.kind === 'page' ? typeOf.get(r.slug) : collectionOf.get(r.id);
    if (found === undefined) return { path: r.path, code: 'missing_target', message: r.kind === 'page' ? 'The page it refers to does not exist' : 'The item it refers to does not exist' };
    if (r.wants && found !== r.wants) return { path: r.path, code: 'wrong_target', message: r.kind === 'page' ? `The page it refers to is not of type ${r.wants}` : `The item it refers to is not in ${r.wants}` };
    return null;
  };
  return checked.map(({ problems, references }) => [...problems, ...references.map(target).filter((p) => p !== null)]);
}

const STATUSES: Record<'live' | 'draft' | 'all', ContentStatus[]> = {
  // A scheduled item is published without anybody looking, so it counts with what is live
  live: ['PUBLISHED', 'SCHEDULED'],
  draft: ['DRAFT'],
  all: ['PUBLISHED', 'SCHEDULED', 'DRAFT'],
};
const BATCH = 200;
/** Problems told per item; `problem_count` has them all */
const TOLD = 50;

export interface ReportQuery {
  status?: keyof typeof STATUSES | undefined;
  page_type?: string | undefined;
  collection?: string | undefined;
  page?: number | undefined;
  page_size?: number | undefined;
}

type Finding = {
  id: string;
  title: string;
  status: string;
  locale: string;
  problem_count: number;
  problems: ContentProblem[];
} & ({ type: 'page'; page_type: string; slug: string } | { type: 'collection_item'; collection: string; item: number });

const titleOf = (fields: Fields, otherwise: string) => [fields.title, fields.name].find((v): v is string => typeof v === 'string' && v.length > 0) ?? otherwise;

/**
 * Every item whose newest version, which is what Publish puts live, does not fit its type; per language. The
 * whole environment is read, a batch at a time; only what has problems is kept.
 */
export async function contentReport(organizationId: string, query: ReportQuery = {}) {
  const status = { in: STATUSES[query.status ?? 'live'] };
  const findings: Finding[] = [];
  const byProblem: Record<string, number> = {};
  let checked = 0;
  let refused = 0;

  const take = async <T extends { entry: Entry }>(rows: T[], finding: (row: T, told: Pick<Finding, 'problem_count' | 'problems'>) => Finding) => {
    const results = await problemsOf(organizationId, rows.map((r) => r.entry));
    checked += rows.length;
    results.forEach((problems, i) => {
      if (!problems.length) return;
      refused += 1;
      for (const p of problems) byProblem[p.code] = (byProblem[p.code] ?? 0) + 1;
      findings.push(finding(rows[i]!, { problem_count: problems.length, problems: problems.slice(0, TOLD) }));
    });
  };

  if (!query.collection) {
    for (let after = ''; ; ) {
      const pages = await prisma.page.findMany({
        where: { organizationId, deletedAt: null, status, id: { gt: after }, pageType: query.page_type ? { slug: query.page_type } : { isNot: null } },
        select: { id: true, slug: true, status: true, pageType: { select: { slug: true, schema: true } } },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (!pages.length) break;
      after = pages.at(-1)!.id;
      const byId = new Map(pages.map((p) => [p.id, p]));
      const versions = await prisma.$queryRaw<Array<{ pageId: string; locale: string; title: string; fields: Fields | null }>>`
        SELECT DISTINCT ON (v."pageId", v."locale") v."pageId", v."locale", v."title", v."fields"
        FROM "PageVersion" v WHERE v."pageId" IN (${Prisma.join([...byId.keys()])})
        ORDER BY v."pageId", v."locale", v."versionNumber" DESC`;
      await take(
        versions.map((v) => ({ v, page: byId.get(v.pageId)!, entry: { kind: 'page' as const, fields: v.fields ?? {}, schema: byId.get(v.pageId)!.pageType!.schema } })),
        ({ v, page }, told) => ({ type: 'page', id: page.id, page_type: page.pageType!.slug, slug: page.slug, title: v.title || page.slug, status: page.status.toLowerCase(), locale: v.locale, ...told })
      );
      if (pages.length < BATCH) break;
    }
  }

  if (!query.page_type) {
    for (let after = ''; ; ) {
      const items = await prisma.collectionItem.findMany({
        where: { organizationId, deletedAt: null, status, id: { gt: after }, ...(query.collection && { collection: { key: query.collection } }) },
        select: { id: true, numericId: true, status: true, collection: { select: { key: true, name: true, schema: true } } },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (!items.length) break;
      after = items.at(-1)!.id;
      const byId = new Map(items.map((i) => [i.id, i]));
      const versions = await prisma.$queryRaw<Array<{ collectionItemId: string; locale: string; fields: Fields | null }>>`
        SELECT DISTINCT ON (v."collectionItemId", v."locale") v."collectionItemId", v."locale", v."fields"
        FROM "CollectionItemVersion" v WHERE v."collectionItemId" IN (${Prisma.join([...byId.keys()])})
        ORDER BY v."collectionItemId", v."locale", v."versionNumber" DESC`;
      await take(
        versions.map((v) => ({ v, item: byId.get(v.collectionItemId)!, entry: { kind: 'collection_item' as const, fields: v.fields ?? {}, schema: byId.get(v.collectionItemId)!.collection.schema } })),
        ({ v, item }, told) => ({
          type: 'collection_item', id: item.id, collection: item.collection.key, item: item.numericId,
          title: titleOf(v.fields ?? {}, `${item.collection.name} ${item.numericId}`), status: item.status.toLowerCase(), locale: v.locale, ...told,
        })
      );
      if (items.length < BATCH) break;
    }
  }

  const place = (f: Finding) => (f.type === 'page' ? ['0', f.page_type, f.slug, f.locale] : ['1', f.collection, String(f.item).padStart(10, '0'), f.locale]).join('\u0000');
  findings.sort((a, b) => (place(a) < place(b) ? -1 : 1));
  const page = query.page ?? 1;
  const size = query.page_size ?? 25;
  return {
    data: findings.slice((page - 1) * size, page * size),
    meta: { count: findings.length, previous_page: page > 1 ? page - 1 : null, next_page: page * size < findings.length ? page + 1 : null },
    summary: { checked, refused, by_problem: byProblem },
  };
}

/** One item: its newest version in a language, with `fields` laid over it as a save does. Null: not in that language. */
export async function checkItem(kind: 'page' | 'collection_item', organizationId: string, id: string, locale: string | undefined, fields: Fields = {}) {
  const newest = { where: locale ? { locale } : {}, orderBy: { versionNumber: 'desc' as const } };
  let schema: unknown;
  let versions: Array<{ locale: string; fields: unknown }>;
  if (kind === 'page') {
    const page = await prisma.page.findFirstOrThrow({ where: { id, organizationId }, select: { pageType: { select: { schema: true } }, versions: { ...newest, select: { locale: true, fields: true } } } });
    if (!page.pageType) return { locale: locale ?? page.versions[0]?.locale ?? 'en', problems: [] };
    ({ versions } = page);
    schema = page.pageType.schema;
  } else {
    const item = await prisma.collectionItem.findFirstOrThrow({ where: { id, organizationId }, select: { collection: { select: { schema: true } }, versions: { ...newest, select: { locale: true, fields: true } } } });
    ({ versions } = item);
    schema = item.collection.schema;
  }
  const version = locale ? versions[0] : (versions.find((v) => v.locale === 'en') ?? versions[0]);
  if (!version) return null;
  const [problems] = await problemsOf(organizationId, [{ kind, schema, fields: { ...((version.fields ?? {}) as Fields), ...fields } }]);
  return { locale: version.locale, problems: problems! };
}
