<script setup lang="ts">
/**
 * Renders any view model from the loader: pages (with sections, details,
 * listings and posts), collection items, generated listings, the blog and posts.
 */
import type { FormPayload } from '../../shared/loomwork/forms';
import type { PublicSiteConfig } from '../../shared/loomwork/site';
import type { Chrome, View } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import BuiltinPage from './BuiltinPage.vue';
import DemoNotice from './DemoNotice.vue';
import CardGrid from './CardGrid.vue';
import ContactBlock from './ContactBlock.vue';
import FieldViews from './FieldViews.vue';
import HeroBlock from './HeroBlock.vue';
import ListingBlock from './ListingBlock.vue';
import LwImage from './LwImage.vue';
import PostListBlock from './PostListBlock.vue';
import SectionList from './SectionList.vue';
import ShopView from './ShopView.vue';
import VideoHero from './sections/VideoHero.vue';
import { computed } from 'vue';
import { wrapHtmlImages } from '../../shared/loomwork/lightbox';
import { shareBarHtml } from '../../shared/loomwork/social';
import { hasPostNav, postNavHtml, postNavLabels } from '../../shared/loomwork/post-nav';
import { jsonLdText, type SectionContext } from '../../shared/loomwork/showcase';

const props = withDefaults(
  defineProps<{
    view: View;
    chrome: Chrome;
    forms?: Record<string, FormPayload>;
    formLinks?: Array<{ key: string; name: string; href: string }>;
    site?: PublicSiteConfig;
    query?: Record<string, string>;
  }>(),
  { forms: () => ({}), formLinks: () => [], site: () => ({ demo: false, analytics: {} }), query: () => ({}) }
);
const contactNote = () =>
  props.site.demo ? `This is a demo site. Messages sent here go to the Loomwork team, not to ${props.chrome.siteName}, which is fictitious.` : undefined;
const origin = (u: unknown) => {
  try {
    return typeof u === 'string' ? new URL(u).origin : undefined;
  } catch {
    return undefined;
  }
};
const ctx = computed<SectionContext>(() => ({
  siteName: props.chrome.siteName,
  siteUrl: 'seo' in props.view ? origin(props.view.seo.canonical) : undefined,
  forms: props.forms,
  query: props.query,
  ...(props.chrome.social?.length && { social: props.chrome.social }),
  turnstileSiteKey: props.site.turnstileSiteKey,
  ...(props.site.demo && { formNote: `This is a demo site. What you send here goes to the Loomwork team, not to ${props.chrome.siteName}, which is fictitious.` }),
}));
// The share bar (spec 062): set by the loader when the site shares this kind of page; /lw-share.js reveals copy/native
const share = computed(() => (props.chrome.share ? shareBarHtml(props.chrome.share) : ''));
// A page whose first section is a video hero shows it in place of the plain hero.
const videoHero = computed(() => (props.view.kind === 'page' && props.view.sections[0]?.type === 'video_hero' ? props.view.sections[0] : undefined));
const date = (iso: string | null, locale: string) =>
  iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso)) : '';
</script>

<template>
  <template v-if="view.kind === 'page'">
    <VideoHero v-if="videoHero" :section="videoHero" :hero="view.hero" />
    <HeroBlock v-else :hero="view.hero" />
    <ContactBlock
      v-if="view.contact"
      :contact="view.contact"
      :t="chrome.t"
      :form="forms.contact"
      :query="query"
      :turnstile-site-key="site.turnstileSiteKey"
      :note="contactNote()"
    />
    <div v-if="view.details.length" class="container">
      <FieldViews :views="view.details" />
    </div>
    <SectionList :sections="videoHero ? view.sections.slice(1) : view.sections" :ctx="ctx" />
    <ListingBlock v-for="l in view.listings" :key="l.key" :listing="l" :show-title="view.listings.length > 1 || view.sections.length > 0" />
    <PostListBlock v-if="view.posts" :posts="view.posts" :t="chrome.t" :blog-href="chrome.blogHref" />
    <div v-if="share" class="container share-slot" v-html="share" />
  </template>

  <template v-else-if="view.kind === 'item'">
    <HeroBlock :hero="view.hero" zoom>
      <p v-if="view.event" class="actions">
        <a class="button button-secondary" :href="view.event.ics" :download="view.event.file">Add to calendar<span class="visually-hidden">: {{ view.hero.title }}</span></a>
      </p>
    </HeroBlock>
    <!-- Event JSON-LD when the CMS sends none: a raw <script> (Vue templates can't contain one); its text can't close the tag -->
    <div v-if="view.event?.jsonLd" class="lw-json-ld" hidden v-html="`<script type=&quot;application/ld+json&quot;>${jsonLdText(view.event.jsonLd)}</` + 'script>'"></div>
    <div class="container">
      <DemoNotice :text="view.notice" />
      <FieldViews :views="view.details" />
      <div v-if="share" class="share-slot" v-html="share" />
    </div>
  </template>

  <template v-else-if="view.kind === 'listing'">
    <HeroBlock :hero="view.hero" />
    <ListingBlock v-for="l in view.listings" :key="l.key" :listing="l" :show-title="view.listings.length > 1" />
  </template>

  <template v-else-if="view.kind === 'blog'">
    <HeroBlock :hero="view.hero">
      <template v-if="view.author" #before>
        <LwImage v-if="view.author.profile_image" :image="{ src: view.author.profile_image, alt: '', width: 96, height: 96 }" eager class="avatar avatar-lg" sizes="96px" />
      </template>
      <p v-if="view.author?.title" class="muted">{{ view.author.title }}</p>
      <p v-if="view.author?.bio">{{ view.author.bio }}</p>
    </HeroBlock>
    <PostListBlock :posts="view.posts" :t="chrome.t" :blog-href="chrome.blogHref" />
  </template>

  <template v-else-if="view.kind === 'shop'">
    <ShopView :view="view" />
    <div v-if="share" class="container share-slot" v-html="share" />
  </template>

  <BuiltinPage v-else-if="view.kind === 'builtin'" :view="view" :chrome="chrome" :site="site" :forms="forms" :query="query" />

  <article v-else-if="view.kind === 'post'" class="post">
    <header class="container narrow post-header">
      <p class="muted">
        <time :datetime="view.post.published ?? undefined">{{ date(view.post.published, chrome.locale) }}</time>
        · {{ chrome.t.by }} <AppLink :href="view.authorCard.href">{{ view.authorCard.name }}</AppLink>
      </p>
      <h1>{{ view.hero.title }}</h1>
      <p v-if="view.hero.subtitle" class="lead">{{ view.hero.subtitle }}</p>
    </header>
    <figure v-if="view.hero.image" class="container post-image">
      <LwImage :image="view.hero.image" eager sizes="(min-width: 1024px) 960px, 100vw" lightbox />
    </figure>
    <div class="container narrow prose post-body" data-lightbox-scope v-html="wrapHtmlImages(view.body)" />
    <div v-if="share" class="container narrow share-slot" v-html="share" />
    <footer class="container narrow post-footer">
      <ul v-if="view.terms.categories.length || view.terms.tags.length" class="tag-list" role="list">
        <li v-for="c in view.terms.categories" :key="c.href"><AppLink :href="c.href" class="badge badge-strong">{{ c.label }}</AppLink></li>
        <li v-for="c in view.terms.tags" :key="c.href"><AppLink :href="c.href" class="badge">{{ c.label }}</AppLink></li>
      </ul>
      <aside class="author-card">
        <LwImage v-if="view.authorCard.image" :image="{ ...view.authorCard.image, alt: '' }" class="avatar" sizes="64px" />
        <div>
          <p><strong><AppLink :href="view.authorCard.href">{{ view.authorCard.name }}</AppLink></strong></p>
          <p v-if="view.authorCard.title" class="muted">{{ view.authorCard.title }}</p>
          <p v-if="view.authorCard.bio">{{ view.authorCard.bio }}</p>
        </div>
      </aside>
      <div
        v-if="hasPostNav(view.nav)"
        class="post-nav-slot"
        v-html="postNavHtml(view.nav, postNavLabels(chrome.t))"
      />
    </footer>
    <section v-if="view.related.length" class="container related">
      <h2>{{ chrome.t.related }}</h2>
      <CardGrid :cards="view.related" />
    </section>
  </article>

  <div v-else class="container narrow not-found">
    <h1>{{ view.kind === 'gone' ? chrome.t.gone : chrome.t.notFound }}</h1>
    <p>{{ chrome.t.notFoundText }}</p>
    <p><AppLink :href="chrome.nav[0]?.href ?? '/'" class="button">{{ chrome.t.goHome }}</AppLink></p>
  </div>
  <aside v-if="formLinks.length && view.kind !== 'notfound'" class="container form-links">
    <p v-for="l in formLinks" :key="l.key">
      <strong>Planning something?</strong> <AppLink :href="l.href" class="button button-secondary">{{ l.name }}</AppLink>
    </p>
  </aside>
</template>
