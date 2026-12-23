/**
 * An ending that goes to a page of the site (spec 080, step 2): from the reference an ending stores
 * (`/v2/pages/<page type>/<slug>/`) to the page's address on the site and its title.
 *
 * The page is looked for in the form's own environment only, published, in the site's default language (a
 * submission does not say which language its page was in). Its address comes from the same pieces the SEO module
 * uses for a page's canonical URL. Anything that cannot be answered safely is null: the site then shows the
 * ending in place.
 */
import { isEndingPagePath, parseEndingPage, type EndingPage, type FormDefinition } from '@loomwork-cms/forms';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { itemPath, typeConfigFor } from '../seo/resolve-seo.js';
import { pageSubject } from '../seo/seo-items.js';
import { matchRedirect, normalizePath } from '../seo/seo.output.js';
import { loadSeoContext, typeSeoFromSchema, type SeoContext } from '../seo/site.service.js';

/** A slug renamed more often than this between two publishes of a form is not followed. */
const MAX_HOPS = 5;
const TITLE_MAX = 255;

/** A path the API will answer: one a site may follow, with nothing a browser reads as another host. */
const answerable = (path: string) => isEndingPagePath(path) && !path.includes('\\') && !path.includes('//');

type Found = Prisma.PageGetPayload<{ include: { pageType: true; versions: true } }>;

/** The published page with this slug and type, with the version that is live in this language. Not a doc page: it has no address as a page. */
async function publishedPage(organizationId: string, pageTypeId: string | null, slug: string, locale: string): Promise<Found | null> {
  const page = await prisma.page.findFirst({
    where: { organizationId, slug, pageTypeId, deletedAt: null, status: 'PUBLISHED', docVersionId: null },
    include: { pageType: true, versions: { where: { locale, isDraft: false }, orderBy: { versionNumber: 'desc' }, take: 1 } },
  });
  return page && page.versions.length ? page : null;
}

function pathOf(ctx: SeoContext, page: Found, locale: string): string | null {
  const subject = pageSubject(page, page.versions[0]!);
  const pattern = typeConfigFor('page', subject.type, ctx.site).url_pattern;
  if (!pattern) return null;
  const path = itemPath(pattern, subject.item, locale, ctx.defaultLocale);
  return answerable(path) ? path : null;
}

function answer(page: Found, path: string): EndingPage {
  // Spec 073: a members-only page is a fine place to land (the site decides who sees it), but its title is content
  const title = page.accessMode === 'RESTRICTED' ? '' : pageSubject(page, page.versions[0]!).item.title;
  return { path, title: String(title ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, TITLE_MAX) };
}

async function resolve(organizationId: string, ref: unknown): Promise<EndingPage | null> {
  const parsed = parseEndingPage(ref);
  if (!parsed) return null;
  const type = parsed.page_type === '*' ? null : await prisma.pageType.findFirst({ where: { organizationId, slug: parsed.page_type } });
  if (parsed.page_type !== '*' && !type) return null;
  const ctx = await loadSeoContext(organizationId);
  const locale = ctx.defaultLocale;

  const page = await publishedPage(organizationId, type?.id ?? null, parsed.slug, locale);
  if (page) {
    const path = pathOf(ctx, page, locale);
    return path ? answer(page, path) : null;
  }

  // Not under that slug (any more). Where the site sends a visitor who asks for the old address, if that is a
  // published page of the same type: a rename leaves such a redirect. Read without counting a hit.
  const pattern = typeConfigFor('page', typeSeoFromSchema(type?.schema), ctx.site).url_pattern;
  if (!pattern) return null;
  let at = itemPath(pattern, { kind: 'page', slug: parsed.slug, type: type?.slug ?? null, title: '', fields: {} }, locale, ctx.defaultLocale);
  const rules = await prisma.redirect.findMany({ where: { organizationId, isActive: true } });
  if (!rules.length) return null;
  const seen = new Set<string>([normalizePath(at)]);
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const match = matchRedirect(rules, at);
    if (!match || match.status === 410 || !answerable(match.to)) return null;
    at = normalizePath(match.to);
    if (seen.has(at)) return null;
    seen.add(at);
    // The page that lives there: one of this type whose own address is exactly this one
    const slug = at.slice(at.lastIndexOf('/') + 1);
    const moved = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(slug) && slug.length <= 255 ? await publishedPage(organizationId, type?.id ?? null, slug, locale) : null;
    if (moved && pathOf(ctx, moved, locale) === at) return answer(moved, at);
  }
  return null;
}

/**
 * The page an ending goes to, as the API answers it, or null: no `page`, not of the reference form, not in this
 * environment, not published in the site's default language, in the bin, or with an address that cannot be
 * worked out. Never throws: a form keeps working whatever happens to its page.
 */
export async function resolveEndingPage(organizationId: string, ref: unknown): Promise<EndingPage | null> {
  if (ref === undefined || ref === null) return null;
  try {
    return await resolve(organizationId, ref);
  } catch {
    // (Nothing is logged: the reference is the owner's, and the form works without its page)
    return null;
  }
}

/**
 * What the form's owner should know about the pages its endings go to. Not problems: a form with a page that is
 * missing saves, publishes and works (the ending is shown in place). One line for every reason, so that a page
 * of another environment cannot be told from one that is nowhere.
 */
export async function endingPageWarnings(organizationId: string, def: FormDefinition): Promise<string[]> {
  const warnings: string[] = [];
  for (const e of Array.isArray(def?.endings) ? def.endings : []) {
    if (e?.page === undefined || !parseEndingPage(e.page) || e.redirect_url !== undefined) continue;
    if (!(await resolveEndingPage(organizationId, e.page))) {
      warnings.push(`ending ${String(e.id).slice(0, 40)}: the page it goes to was not found or is not published, so the ending is shown in place`);
    }
  }
  return warnings;
}
