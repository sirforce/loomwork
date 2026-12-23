<script setup lang="ts">
/**
 * One route for the whole site. The server resolves the path from content
 * (url patterns of page types, collections and posts), adds the built-in pages
 * (contact, privacy, demo, forms) and demo notices, and returns a view model;
 * this page renders it and sets <head> from its seo block.
 */
import { computed, watchEffect } from 'vue';
import { notFoundTitle, type ResolvedPage } from '../../shared/loomwork/site';
import ContentView from '../components/ContentView.vue';
import SiteAnalytics from '../components/SiteAnalytics.vue';
import SiteFooter from '../components/SiteFooter.vue';
import SiteHeader from '../components/SiteHeader.vue';
import { useLoomworkHead } from '../composables/useLoomworkHead';
import { shareHeadInput } from '../composables/useShare';
import { bannerHeadInput } from '../composables/useSiteBanners';

const route = useRoute();
// `category` and `sku` are for the shop (/shop?category=…, /shop/<product>?sku=…)
const query = computed(() => ({ path: route.path, page: route.query.page ?? undefined, category: route.query.category ?? undefined, sku: route.query.sku ?? undefined }));
const { data, error } = await useFetch<ResolvedPage>('/api/view', {
  query,
  key: computed(() => `view:${route.path}:${route.query.page ?? 1}:${route.query.category ?? ''}:${route.query.sku ?? ''}`),
});
if (error.value || !data.value) {
  throw createError({ statusCode: 502, statusMessage: 'The content API is not reachable', fatal: true });
}

const view = computed(() => data.value!.view);
const chrome = computed(() => data.value!.chrome);
// For the persistent audio player in app.vue (outside the page, so it survives navigation)
const siteName = useState<string>('lw-site-name', () => '');
watchEffect(() => (siteName.value = chrome.value.siteName));
const params = computed(() =>
  Object.fromEntries(Object.entries(route.query).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : Array.isArray(v) && typeof v[0] === 'string' ? [[k, v[0]]] : [])))
);
if (view.value.kind === 'notfound' && import.meta.server) setResponseStatus(useRequestEvent()!, 404);

useLoomworkHead(
  computed(() => ('seo' in view.value ? view.value.seo : undefined)),
  computed(() => chrome.value.locale)
);
// Notification banners (spec 061): /lw-banners.js in the head when the site has any
useHead(() => bannerHeadInput(chrome.value) as never);
// Share bar (spec 062): /lw-share.js, deferred, only on pages that have one
useHead(() => shareHeadInput(chrome.value) as never);
useHead(() => (view.value.kind === 'notfound' || view.value.kind === 'gone' ? { title: notFoundTitle(chrome.value, view.value.kind === 'gone'), meta: [{ name: 'robots', content: 'noindex' }] } : {}));
</script>

<template>
  <div class="site">
    <SiteHeader :chrome="chrome" :current-path="route.path" />
    <main id="main" tabindex="-1">
      <ContentView :view="view" :chrome="chrome" :forms="data!.forms" :form-links="data!.formLinks" :site="data!.site" :query="params" />
    </main>
    <SiteFooter :chrome="chrome" />
    <SiteAnalytics :embeds="chrome.embeds ?? []" />
  </div>
</template>
