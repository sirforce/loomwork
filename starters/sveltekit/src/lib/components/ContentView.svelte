<script lang="ts">
  /**
   * Renders any view model from the loader: pages (with sections, details,
   * listings and posts), collection items, generated listings, the blog and posts.
   */
  import type { FormPayload } from '#lib/loomwork/forms';
  import type { PublicSiteConfig } from '#lib/loomwork/site';
  import type { Chrome, View } from '#lib/loomwork/types';
  import BuiltinPage from './BuiltinPage.svelte';
  import CardGrid from './CardGrid.svelte';
  import DemoNotice from './DemoNotice.svelte';
  import ContactBlock from './ContactBlock.svelte';
  import FieldViews from './FieldViews.svelte';
  import HeroBlock from './HeroBlock.svelte';
  import ListingBlock from './ListingBlock.svelte';
  import LwImage from './LwImage.svelte';
  import PostListBlock from './PostListBlock.svelte';
  import SectionList from './SectionList.svelte';
  import ShopView from './ShopView.svelte';
  import VideoHero from './sections/VideoHero.svelte';
  import { wrapHtmlImages } from '#lib/loomwork/lightbox';
  import { postNavHtml, postNavLabels } from '#lib/loomwork/post-nav';
  import { SHARE_SCRIPT_PATH, shareBarHtml } from '#lib/loomwork/social';
  import { jsonLdText, type SectionContext } from '#lib/loomwork/showcase';

  let {
    view,
    chrome,
    forms = {},
    formLinks = [],
    site = { demo: false, analytics: {} },
    query = {},
  }: {
    view: View;
    chrome: Chrome;
    forms?: Record<string, FormPayload>;
    formLinks?: Array<{ key: string; name: string; href: string }>;
    site?: PublicSiteConfig;
    query?: Record<string, string>;
  } = $props();
  const contactNote = $derived(
    site.demo ? `This is a demo site. Messages sent here go to the Loomwork team, not to ${chrome.siteName}, which is fictitious.` : undefined
  );
  const origin = (u: unknown) => {
    try {
      return typeof u === 'string' ? new URL(u).origin : undefined;
    } catch {
      return undefined;
    }
  };
  const ctx: SectionContext = $derived({
    siteName: chrome.siteName,
    siteUrl: 'seo' in view ? origin(view.seo.canonical) : undefined,
    forms,
    query,
    ...(chrome.social?.length && { social: chrome.social }),
    turnstileSiteKey: site.turnstileSiteKey,
    ...(site.demo && { formNote: `This is a demo site. What you send here goes to the Loomwork team, not to ${chrome.siteName}, which is fictitious.` }),
  });
  // The share bar (spec 062): set by the loader when the site shares this kind of page; /lw-share.js (deferred,
  // only on these pages) reveals "Copy link" and the share sheet
  const share = $derived(chrome.share ? shareBarHtml(chrome.share) : '');
  const shareScript = `<script src="${SHARE_SCRIPT_PATH}" defer></` + 'script>';
  // A page whose first section is a video hero shows it in place of the plain hero.
  const videoHero = $derived(view.kind === 'page' && view.sections[0]?.type === 'video_hero' ? view.sections[0] : undefined);
  const date = (iso: string | null, locale: string) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso)) : '';
</script>

<svelte:head>
  {#if share}{@html shareScript}{/if}
</svelte:head>

{#if view.kind === 'page'}
  {#if videoHero}<VideoHero section={videoHero} hero={view.hero} />{:else}<HeroBlock hero={view.hero} />{/if}
  {#if view.contact}
    <ContactBlock contact={view.contact} t={chrome.t} form={forms.contact} {query} turnstileSiteKey={site.turnstileSiteKey} note={contactNote} />
  {/if}
  {#if view.details.length}<div class="container"><FieldViews views={view.details} /></div>{/if}
  <SectionList sections={videoHero ? view.sections.slice(1) : view.sections} {ctx} />
  {#each view.listings as l (l.key)}<ListingBlock listing={l} showTitle={view.listings.length > 1 || view.sections.length > 0} />{/each}
  {#if view.posts}<PostListBlock posts={view.posts} t={chrome.t} blogHref={chrome.blogHref} />{/if}
  {#if share}<div class="container share-slot">{@html share}</div>{/if}
{:else if view.kind === 'item'}
  <HeroBlock hero={view.hero} zoom>
    {#if view.event}
      <p class="actions">
        <a class="button button-secondary" href={view.event.ics} download={view.event.file}>Add to calendar<span class="visually-hidden">: {view.hero.title}</span></a>
      </p>
    {/if}
  </HeroBlock>
  {#if view.event?.jsonLd}
    <!-- Event JSON-LD when the CMS sends none; its text can't close the tag (jsonLdText) -->
    {@html `<script type="application/ld+json">${jsonLdText(view.event.jsonLd)}</` + 'script>'}
  {/if}
  <div class="container">
    <DemoNotice text={view.notice} /><FieldViews views={view.details} />
    {#if share}<div class="share-slot">{@html share}</div>{/if}
  </div>
{:else if view.kind === 'listing'}
  <HeroBlock hero={view.hero} />
  {#each view.listings as l (l.key)}<ListingBlock listing={l} showTitle={view.listings.length > 1} />{/each}
{:else if view.kind === 'blog'}
  {@const author = view.author}
  <HeroBlock hero={view.hero}>
    {#snippet before()}
      {#if author?.profile_image}<LwImage image={{ src: author.profile_image, alt: '', width: 96, height: 96 }} eager class="avatar avatar-lg" sizes="96px" />{/if}
    {/snippet}
    {#if author?.title}<p class="muted">{author.title}</p>{/if}
    {#if author?.bio}<p>{author.bio}</p>{/if}
  </HeroBlock>
  <PostListBlock posts={view.posts} t={chrome.t} blogHref={chrome.blogHref} />
{:else if view.kind === 'shop'}
  <ShopView {view} />
  {#if share}<div class="container share-slot">{@html share}</div>{/if}
{:else if view.kind === 'builtin'}
  <BuiltinPage {view} {chrome} {site} {forms} {query} />
{:else if view.kind === 'post'}
  <article class="post">
    <header class="container narrow post-header">
      <p class="muted">
        <time datetime={view.post.published ?? undefined}>{date(view.post.published, chrome.locale)}</time>
        · {chrome.t.by} <a href={view.authorCard.href}>{view.authorCard.name}</a>
      </p>
      <h1>{view.hero.title}</h1>
      {#if view.hero.subtitle}<p class="lead">{view.hero.subtitle}</p>{/if}
    </header>
    {#if view.hero.image}
      <figure class="container post-image"><LwImage image={view.hero.image} eager sizes="(min-width: 1024px) 960px, 100vw" lightbox /></figure>
    {/if}
    <div class="container narrow prose post-body" data-lightbox-scope>{@html wrapHtmlImages(view.body)}</div>
    {#if share}<div class="container narrow share-slot">{@html share}</div>{/if}
    <footer class="container narrow post-footer">
      {#if view.terms.categories.length || view.terms.tags.length}
        <ul class="tag-list" role="list">
          {#each view.terms.categories as c (c.href)}<li><a href={c.href} class="badge badge-strong">{c.label}</a></li>{/each}
          {#each view.terms.tags as c (c.href)}<li><a href={c.href} class="badge">{c.label}</a></li>{/each}
        </ul>
      {/if}
      <aside class="author-card">
        {#if view.authorCard.image}<LwImage image={{ ...view.authorCard.image, alt: '' }} class="avatar" sizes="64px" />{/if}
        <div>
          <p><strong><a href={view.authorCard.href}>{view.authorCard.name}</a></strong></p>
          {#if view.authorCard.title}<p class="muted">{view.authorCard.title}</p>{/if}
          {#if view.authorCard.bio}<p>{view.authorCard.bio}</p>{/if}
        </div>
      </aside>
      {@html postNavHtml(view.nav, postNavLabels(chrome.t))}
    </footer>
    {#if view.related.length}
      <section class="container related">
        <h2>{chrome.t.related}</h2>
        <CardGrid cards={view.related} />
      </section>
    {/if}
  </article>
{:else}
  <div class="container narrow not-found">
    <h1>{view.kind === 'gone' ? chrome.t.gone : chrome.t.notFound}</h1>
    <p>{chrome.t.notFoundText}</p>
    <p><a href={chrome.nav[0]?.href ?? '/'} class="button">{chrome.t.goHome}</a></p>
  </div>
{/if}
{#if formLinks.length && view.kind !== 'notfound'}
  <aside class="container form-links">
    {#each formLinks as l (l.key)}<p><strong>Planning something?</strong> <a href={l.href} class="button button-secondary">{l.name}</a></p>{/each}
  </aside>
{/if}
