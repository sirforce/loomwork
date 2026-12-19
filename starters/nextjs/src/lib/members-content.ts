import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { createClient, LoomworkError, type CollectionItem, type LoomworkClient, type Page, type Post } from '@loomwork-cms/client';
import { config } from './config';
import { MEMBER_COOKIE, openSession, visitorClaimsFor, type MemberSession } from './members';
import { loadCollection, loadSiteIndex, type SiteIndex } from './loomwork/site-index';
import { buildPageModel, type DataSource, type PageModel } from './loomwork/page-model';
import { resolveRoute } from './loomwork/routing';
import { withNoindex } from './loomwork/seo';

/** The signed-in member of this request, or null */
export const currentMember = cache(async (): Promise<MemberSession | null> => openSession((await cookies()).get(MEMBER_COOKIE)?.value));

/**
 * The API client for one member, for one request: every read carries their claims, and none of it is cached
 * (`withVisitor` fetches with `cache: 'no-store'`). Never keep this client, or anything it returns, for another
 * request: the next visitor may hold other tags, or none.
 */
const memberClient = cache(async (): Promise<LoomworkClient | null> => {
  const member = await currentMember();
  if (!member) return null;
  const client = createClient({ baseUrl: config.apiUrl, token: config.readToken, requestInit: { cache: 'no-store' } }).withVisitor(await visitorClaimsFor(member));
  // Ask the API once whether it takes this visitor's token. It may not: the signing secret was replaced or
  // removed, or the session holds a tag that is not one. Then the visitor reads as anyone does, on the cached
  // site. Without this check every read would fail, and a signed-in visitor would get 404s on public pages too.
  try {
    await client.seo.site();
    return client;
  } catch (error) {
    if (error instanceof LoomworkError && error.status === 401) {
      console.warn(`[loomwork] The API refused this site's visitor token (${error.code ?? 'unauthorized'}): check LOOMWORK_VISITOR_SECRET and LOOMWORK_VISITOR_AUDIENCE. Members are shown the public site.`);
      return null;
    }
    throw error;
  }
});

/** The member whose token the API accepts, for this request: null for anyone else, a refused token included */
export const activeMember = cache(async (): Promise<MemberSession | null> => ((await memberClient()) ? currentMember() : null));

/** A path segment as written, or as it came when its escapes are not valid (which then matches nothing) */
const decode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** The site as this member sees it: the public pages and the restricted ones their tags open */
const memberIndex = cache(async (): Promise<SiteIndex | null> => {
  const client = await memberClient();
  return client ? loadSiteIndex(client, { pageTypes: config.pageTypes, collections: config.collections }) : null;
});

/** The page model for a content URL as the signed-in member may read it; null when there is no member or no such page */
export async function loadMemberContent(lang: string, path: string[] = []): Promise<PageModel | null> {
  const [client, index] = [await memberClient(), await memberIndex()];
  if (!client || !index || !index.locales.includes(lang)) return null;
  const ds: DataSource = {
    page: (type, slug, locale) => client.pages.getOrNull(type, slug, { locale, levels: 2 }) as Promise<Page | null>,
    post: (slug, locale) => client.posts.getOrNull(slug, { locale }) as Promise<Post | null>,
    posts: (opts) => client.posts.list({ excludeBody: true, ...opts }),
    collection: async (key, locale): Promise<CollectionItem[]> => (await loadCollection(client, key, locale)) ?? [],
  };
  const requestPath = `${lang === index.defaultLocale ? '' : `/${lang}`}/${path.map(decode).join('/')}`;
  const route = resolveRoute(index, requestPath);
  if (!route) return null;
  const model = await buildPageModel(index, route, ds);
  // What a member sees is never for a search engine, whatever the page says
  if (model) model.seo = withNoindex(model.seo);
  return model;
}

export interface MemberItem {
  title: string;
  href: string;
}

/** What this member's tags open: the restricted pages and posts that have an address on the site */
export async function memberItems(): Promise<MemberItem[]> {
  const [client, index] = [await memberClient(), await memberIndex()];
  if (!client || !index) return [];
  const items: MemberItem[] = [];
  const path = (canonical: string | null | undefined) => {
    try {
      return canonical ? new URL(canonical).pathname : null;
    } catch {
      return null;
    }
  };
  const types = ['*', ...(await client.schema.pageTypes().catch(() => [])).map((t) => t.slug)];
  for (const type of types) {
    const pages = await client.pages.list(type, { pageSize: 100 }).catch(() => null);
    for (const page of pages?.data ?? []) {
      const href = path(page.seo?.canonical);
      if (page.access?.mode === 'restricted' && href) items.push({ title: (page as Page & { title?: string }).title ?? page.name ?? page.slug, href });
    }
  }
  const posts = await client.posts.list({ excludeBody: true, pageSize: 100 }).catch(() => null);
  for (const post of posts?.data ?? []) {
    const href = path(post.seo?.canonical);
    if (post.access?.mode === 'restricted' && href) items.push({ title: post.title, href });
  }
  return items;
}
