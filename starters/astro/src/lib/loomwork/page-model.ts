/**
 * Everything a route needs to render, built from the index and a data source.
 * Framework-neutral: the Next.js and Astro starters fetch differently but render the
 * same models.
 */
import type { Author, CollectionItem, Page, Paginated, Post } from '@loomwork-cms/client';
import {
  contactView,
  CONTACT_KEYS,
  describeFields,
  detailView,
  faqView,
  formatDate,
  heroView,
  HERO_KEYS,
  cmsHtml,
  href,
  img,
  itemCard,
  sectionsOf,
  type Card,
  type ContactView,
  type DetailView,
  type Faq,
  type FieldView,
  type HeroView,
  type Img,
  type Link,
  type RenderContext,
  type SectionView,
} from './content';
import { blogPath, languageLinks, POSTS_PER_PAGE, type LanguageLink, type Route } from './routing';
import { findNeighbours, NEIGHBOUR_PAGE_SIZE, type PostNav, type PostNavLink } from './post-nav';
import { listingSeo, type ResolvedSeo } from './seo';
import { blogLabel, collectionLinks, footerLinks, homeHref, navigation, postHref } from './site';
import { itemFields, itemId, itemSeo, pageTitle, type SiteIndex } from './site-index';
import { activeBanners, type Banner } from './banners';
import { resolveSharing, shareEnabled, shareUrl, socialLinks, type ShareKind, type ShareNetwork, type SocialLink } from './social';

export interface DataSource {
  page(type: string, slug: string, locale: string): Promise<(Page & { seo?: ResolvedSeo; locale?: string }) | null>;
  post(slug: string, locale: string): Promise<(Post & { seo?: ResolvedSeo }) | null>;
  posts(opts: { page?: number; pageSize?: number; category?: string; tag?: string; author?: string; locale?: string }): Promise<Paginated<Post>>;
  collection(key: string, locale: string): Promise<CollectionItem[]>;
}

export interface Chrome {
  name: string;
  logo: string | null;
  summary: string | null;
  homeHref: string;
  nav: Link[];
  collections: Link[];
  languages: LanguageLink[];
  locale: string;
  path: string;
  /** Demo site (LOOMWORK_DEMO=true): show the demo banner. Set by applyDemo. */
  demo?: boolean;
  /** Demo sites: a second remark in the demo bar (a partly translated locale). Set by applyDemo. */
  demoNote?: string;
  /** Demo sites: other demos linked from the footer ("More demos"). Set by applyDemo and siteChrome. */
  moreDemos?: Link[];
  /** The CMS has a commerce catalog: show the header cart link (spec 057). */
  commerce?: boolean;
  /** Notification banners for this page (spec 061), shown under the demo bar and above the header. */
  banners?: Banner[];
  /** The site's social profiles (spec 062), listed in the footer. Omitted when there are none. */
  social?: SocialLink[];
}

/** A share bar (spec 062): the page's canonical URL, its title and the site's sharing options. */
export interface ShareView {
  url: string;
  title: string;
  via: string | null;
  networks: ShareNetwork[];
}

/** Items appended to a page that sits at a collection's or the blog's base path. */
export type Listing = { title: string; cards: Card[]; more: Link | null; demoNotice?: boolean };

export type PostCard = { title: string; href: string; summary: string | null; image: Img | null; date: string | null; iso: string | null; author: string | null };
export type AuthorView = { name: string; title: string | null; bio: string | null; image: Img | null };

export type PageModel = { seo: ResolvedSeo; chrome: Chrome; share?: ShareView } & (
  | { view: 'landing'; hero: HeroView; sections: SectionView[]; extra: FieldView[]; listing: Listing | null }
  | { view: 'contact'; contact: ContactView; sections: SectionView[] }
  | { view: 'detail'; detail: DetailView; back: Link | null }
  | {
      view: 'post';
      post: { title: string; summary: string | null; html: string; image: Img | null; date: string | null; iso: string | null };
      author: AuthorView | null;
      authorHref: string | null;
      categories: Link[];
      tags: Link[];
      related: PostCard[];
      /** Previous (older) and next (newer) posts in the same locale. */
      nav: PostNav;
      blog: Link;
    }
  | { view: 'blog'; title: string; intro: string | null; author: AuthorView | null; posts: PostCard[]; prev: string | null; next: string | null; categories: Link[]; tags: Link[] }
  | { view: 'collection'; title: string; cards: Card[]; demoNotice?: boolean }
  | { view: 'faq'; title: string; groups: Array<{ topic: string | null; faqs: Faq[] }> }
);

export function authorView(ctx: RenderContext, a: Partial<Author> | null | undefined): AuthorView | null {
  if (!a) return null;
  const full = ctx.index.authors.find((x) => x.slug === a.slug) ?? a;
  const name = [full.first_name, full.last_name].filter(Boolean).join(' ') || full.slug || '';
  return {
    name,
    title: full.title ?? null,
    bio: full.bio ?? null,
    image: full.profile_image ? img(ctx, full.profile_image, '') : null,
  };
}

export function postCard(ctx: RenderContext, p: Post & { seo?: ResolvedSeo }): PostCard {
  return {
    title: p.title,
    href: postHref(ctx.index, p, ctx.locale),
    summary: p.summary,
    image: p.featured_image ? img(ctx, p.featured_image, p.featured_image_alt ?? '') : null,
    date: p.published ? formatDate(p.published, ctx.locale) : null,
    iso: p.published,
    author: [p.author?.first_name, p.author?.last_name].filter(Boolean).join(' ') || null,
  };
}

/** One side of the previous / next post nav. */
export function postNavLink(ctx: RenderContext, p: Post & { seo?: ResolvedSeo }): PostNavLink {
  const c = postCard(ctx, p);
  return { href: c.href, title: c.title, date: c.date, iso: c.iso, image: c.image };
}

export function chrome(index: SiteIndex, route: Pick<Route, 'locale' | 'path' | 'kind'>, seo: ResolvedSeo | null): Chrome {
  return {
    name: index.name,
    logo: index.logo,
    summary: (index.site as { llms?: { summary?: string } }).llms?.summary ?? null,
    homeHref: homeHref(index, route.locale),
    nav: navigation(index, route.locale),
    // Footer links chosen by editors replace the automatic list of collections
    collections: footerLinks(index, route.locale).length ? footerLinks(index, route.locale) : collectionLinks(index, route.locale),
    languages: languageLinks(index, route, seo),
    locale: route.locale,
    path: route.path,
    ...(index.commerce && { commerce: true }),
    ...bannersFor(index, route),
    ...socialFor(index),
  };
}

/** The site's social profiles (omitted when there are none). */
function socialFor(index: SiteIndex): { social?: SocialLink[] } {
  const social = socialLinks((index.site as { social?: unknown }).social);
  return social.length ? { social } : {};
}

/**
 * The share bar for a page of this kind, when the site shares that kind (`site.sharing.enabled_on`) and the page has
 * a canonical URL (or the site a base URL). Never the request's host: previews and tunnels are not shared.
 */
export function shareView(site: unknown, kind: ShareKind, seo: { canonical?: string | null; url?: string | null } | null | undefined, path: string, title: string): ShareView | undefined {
  const s = (site ?? {}) as { sharing?: unknown; base_url?: string | null };
  const sharing = resolveSharing(s.sharing);
  if (!shareEnabled(sharing, kind)) return undefined;
  const url = shareUrl(seo, s, path);
  return url ? { url, title, via: sharing.via, networks: sharing.networks } : undefined;
}

const withShare = <T extends { seo: ResolvedSeo }>(m: T, index: SiteIndex, kind: ShareKind, path: string, title: string): T & { share?: ShareView } => {
  const share = shareView(index.site, kind, m.seo, path, title);
  return share ? { ...m, share } : m;
};

/** The banners active on this page now (omitted when there are none). */
function bannersFor(index: SiteIndex, route: Pick<Route, 'locale' | 'path'>): { banners?: Banner[] } {
  const banners = activeBanners((index.site as { banners?: unknown }).banners, { path: route.path, locale: route.locale });
  return banners.length ? { banners } : {};
}

const termLinks = (ctx: RenderContext, type: 'category' | 'tag', terms: Array<{ slug: string; name: string }>): Link[] =>
  ctx.locale === ctx.index.defaultLocale ? terms.map((t) => ({ href: blogPath(ctx.index, { type, slug: t.slug }), label: t.name })) : [];

/** Build the model for a resolved route. Returns null when the content is gone (404). */
export async function buildPageModel(index: SiteIndex, route: Route, ds: DataSource): Promise<PageModel | null> {
  const ctx: RenderContext = { index, locale: route.locale };
  const withChrome = <T extends { seo: ResolvedSeo }>(m: T) => ({ ...m, chrome: chrome(index, route, m.seo) });

  switch (route.kind) {
    case 'page': {
      const page = await ds.page(route.page.type, route.page.slug, route.locale);
      if (!page) return null;
      const fields = page.fields as Record<string, unknown>;
      const title = pageTitle(page);
      const seo = page.seo ?? listingSeo(index.site, { title, path: route.path, locale: route.locale, type: 'WebPage' });
      const sections = sectionsOf(ctx, fields);
      const share = <T extends { seo: ResolvedSeo }>(m: T) => withShare(m, index, 'pages', route.path, title);
      if (page.page_type === 'contact-page') {
        return withChrome(share({ view: 'contact' as const, seo, contact: contactView(ctx, fields, title), sections }));
      }
      if (page.page_type === 'home' || page.page_type === 'landing-page' || 'sections' in fields) {
        let listing: Listing | null = null;
        if (route.collection) {
          const items = route.locale === index.defaultLocale ? route.collection.items : await ds.collection(route.collection.key, route.locale);
          listing = { title: `All ${route.collection.label.toLowerCase()}`, cards: items.map((i) => itemCard(ctx, i as Record<string, unknown>)), more: null };
        } else if (route.path === index.postsBase) {
          // A page at the blog's path (e.g. a "Journal" landing page) gets the latest posts
          const res = await ds.posts({ page: 1, pageSize: POSTS_PER_PAGE, locale: route.locale });
          listing = {
            title: 'Latest posts',
            cards: res.data.map((p) => {
              const c = postCard(ctx, p);
              return { title: c.title, href: c.href, summary: c.summary, image: c.image };
            }),
            more: res.meta.next_page ? { href: href(ctx, blogPath(index, null, 2)), label: 'Older posts' } : null,
          };
        }
        return withChrome(
          share({
            view: 'landing' as const,
            seo,
            hero: heroView(ctx, fields, title),
            sections,
            extra: describeFields(ctx, fields, HERO_KEYS),
            listing,
          })
        );
      }
      return withChrome(share({ view: 'detail' as const, seo, detail: detailView(ctx, fields, title), back: null }));
    }

    case 'post': {
      const post = await ds.post(route.slug, route.locale);
      if (!post) return null;
      const seo = post.seo ?? listingSeo(index.site, { title: post.title, path: route.path, locale: route.locale, type: 'BlogPosting' });
      const category = post.categories[0]?.slug;
      const [related, neighbours] = await Promise.all([
        category
          ? ds.posts({ category, pageSize: 4, locale: route.locale }).then((r) => r.data.filter((p) => p.slug !== post.slug).slice(0, 3))
          : [],
        findNeighbours((page) => ds.posts({ page, pageSize: NEIGHBOUR_PAGE_SIZE, locale: route.locale }), post.slug).catch(() => ({ previous: null, next: null })),
      ]);
      const author = authorView(ctx, post.author);
      const isDefault = route.locale === index.defaultLocale;
      const postModel = {
        view: 'post' as const,
        seo,
        post: {
          title: post.title,
          summary: post.summary,
          html: cmsHtml(post.body ?? ''),
          image: post.featured_image ? img(ctx, post.featured_image, post.featured_image_alt ?? '') : null,
          date: post.published ? formatDate(post.published, route.locale) : null,
          iso: post.published,
        },
        author,
        authorHref: post.author && isDefault ? blogPath(index, { type: 'author', slug: post.author.slug }) : null,
        categories: termLinks(ctx, 'category', post.categories),
        tags: termLinks(ctx, 'tag', post.tags),
        related: related.map((p) => postCard(ctx, p)),
        nav: { previous: neighbours.previous && postNavLink(ctx, neighbours.previous), next: neighbours.next && postNavLink(ctx, neighbours.next) },
        blog: { href: href(ctx, index.postsBase), label: blogLabel(index) },
      };
      return withChrome(withShare(postModel, index, 'posts', route.path, post.title));
    }

    case 'blog': {
      const f = route.filter;
      const res = await ds.posts({
        page: route.pageNumber,
        pageSize: POSTS_PER_PAGE,
        locale: route.locale,
        ...(f?.type === 'category' && { category: f.slug }),
        ...(f?.type === 'tag' && { tag: f.slug }),
        ...(f?.type === 'author' && { author: f.slug }),
      });
      if (route.pageNumber > 1 && !res.data.length) return null;
      const label = blogLabel(index);
      const term =
        f?.type === 'category' ? index.categories.find((c) => c.slug === f.slug)?.name
        : f?.type === 'tag' ? index.tags.find((t) => t.slug === f.slug)?.name
        : null;
      const author = f?.type === 'author' ? authorView(ctx, index.authors.find((a) => a.slug === f.slug)) : null;
      const title = f?.type === 'category' ? term ?? label : f?.type === 'tag' ? `#${term ?? f.slug}` : author ? author.name : label;
      const page = (n: number) => href(ctx, blogPath(index, f, n));
      const pageSuffix = route.pageNumber > 1 ? ` (page ${route.pageNumber})` : '';
      const intro = f ? null : ((index.site as { llms?: { summary?: string } }).llms?.summary ?? null);
      const seo = listingSeo(index.site, {
        title: `${title}${pageSuffix}`,
        description: f ? `${label}: ${title}` : intro,
        path: route.locale === index.defaultLocale ? route.path : `/${route.locale}${route.path === '/' ? '' : route.path}`,
        locale: route.locale,
      });
      return withChrome({
        view: 'blog' as const,
        seo,
        title,
        intro,
        author,
        posts: res.data.map((p) => postCard(ctx, p)),
        prev: res.meta.previous_page ? page(res.meta.previous_page) : null,
        next: res.meta.next_page ? page(res.meta.next_page) : null,
        categories: termLinks(ctx, 'category', index.categories),
        tags: f ? [] : termLinks(ctx, 'tag', index.tags),
      });
    }

    case 'item': {
      const items = route.locale === index.defaultLocale ? [route.item] : await ds.collection(route.collection.key, route.locale);
      const id = itemId(route.item);
      const item = (items.find((i) => itemId(i) === id) ?? route.item) as Record<string, unknown>;
      const fields = itemFields(item);
      const detail = detailView(ctx, fields, route.collection.label);
      const seo = itemSeo(item) ?? listingSeo(index.site, { title: detail.title, path: route.path, locale: route.locale, type: 'Thing' });
      const backPath = route.collection.basePath;
      return withChrome(
        withShare(
          {
            view: 'detail' as const,
            seo,
            detail,
            back: backPath ? { href: href(ctx, backPath), label: index.pages.find((p) => p.path === backPath)?.title ?? route.collection.label } : null,
          },
          index,
          // The commerce catalog's own collection is a product page; everything else a collection item
          route.collection.key === 'products' ? 'products' : 'items',
          route.path,
          detail.title
        )
      );
    }

    case 'collection': {
      const title = route.collection.label;
      return withChrome({
        view: 'collection' as const,
        seo: listingSeo(index.site, { title, path: route.path, locale: route.locale }),
        title,
        cards: route.collection.items.map((i) => itemCard(ctx, i as Record<string, unknown>)),
      });
    }

    case 'faq': {
      const faqs = [...route.collection.items]
        .map((i) => itemFields(i))
        .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
        .map(faqView)
        .filter((f) => f.question.trim());
      const groups: Array<{ topic: string | null; faqs: Faq[] }> = [];
      for (const faq of faqs) {
        const group = groups.find((g) => g.topic === faq.topic);
        if (group) group.faqs.push(faq);
        else groups.push({ topic: faq.topic, faqs: [faq] });
      }
      const title = 'Frequently asked questions';
      const seo = listingSeo(index.site, { title, path: route.path, locale: route.locale, type: 'FAQPage' });
      seo.json_ld = [
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.html } })),
        },
        ...(seo.json_ld ?? []).filter((n) => n['@type'] === 'BreadcrumbList'),
      ];
      return withChrome({ view: 'faq' as const, seo, title, groups });
    }
  }
}
