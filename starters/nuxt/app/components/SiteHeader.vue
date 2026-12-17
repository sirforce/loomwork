<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { bannersHtml } from '../../shared/loomwork/banners';
import { CART_PATH } from '../../shared/loomwork/commerce';
import { enhanceNav, navFallbackAttrs, navFit, navToggleAttrs } from '../../shared/loomwork/nav';
import type { Chrome } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import LwImage from './LwImage.vue';
import LocaleSwitcher from './LocaleSwitcher.vue';

const props = defineProps<{ chrome: Chrome; currentPath: string }>();
const header = ref<HTMLElement | null>(null);
/** Estimated width for one row (logo, links, cart): CSS shows the menu button below it until the browser measures. */
const fit = computed(() => navFit(props.chrome.siteName, props.chrome.nav.map((l) => l.label), props.chrome.commerce ? ['Cart'] : []));
const toggleAttrs = navToggleAttrs('site-menu');
/** Without JavaScript: a link to the header (opens the menu as the :target) and one to the menu (closes it). */
const fallback = computed(() => navFallbackAttrs('site-header', 'site-menu', props.chrome.t.closeMenu ?? 'Close menu'));
// Notification banners (spec 061): shared-core markup; /lw-banners.js (in the head) applies dismissals before paint
// and handles the buttons, so Vue only swaps the HTML when the page's banners change.
const banners = computed(() => (props.chrome.banners?.length ? bannersHtml(props.chrome.banners) : ''));

// One row when it fits, else the menu button (shared core nav.ts).
let stopNav: (() => void) | undefined;
onMounted(() => {
  if (header.value) stopNav = enhanceNav(header.value);
});
onBeforeUnmount(() => stopNav?.());

// The cart count in the header (spec 057), from the cart in localStorage.
let stopBadges: (() => void) | undefined;
onMounted(async () => {
  const { mountCartBadges } = await import('../../shared/loomwork/commerce-dom');
  stopBadges = mountCartBadges(document);
});
onBeforeUnmount(() => stopBadges?.());
</script>

<template>
  <a class="skip-link" href="#main">{{ chrome.t.skip }}</a>
  <div v-if="chrome.notices?.banner" class="demo-bar" role="note">
    <p class="container">
      <strong>{{ chrome.notices.banner.lead }}</strong> <span aria-hidden="true">·</span> <span class="demo-bar-text">{{ chrome.notices.banner.text }}</span> <span aria-hidden="true">·</span> <a :href="chrome.notices.banner.href">{{ chrome.notices.banner.linkText }}</a>
    </p>
  </div>
  <div v-if="banners" class="lw-banners" data-lw-banners="" tabindex="-1" v-html="banners"></div>
  <div v-if="chrome.preview" class="preview-banner" role="status">
    {{ chrome.t.preview }}
    <a :href="`/api/exit-preview?path=${encodeURIComponent(currentPath)}`">{{ chrome.t.exitPreview }}</a>
  </div>
  <header ref="header" id="site-header" class="site-header" data-lw-nav :data-nav-fit="fit">
    <div class="container header-inner" data-lw-nav-row>
      <AppLink :href="chrome.nav[0]?.href ?? '/'" class="brand">
        <LwImage v-if="chrome.logo" :image="{ ...chrome.logo, alt: '' }" eager class="brand-logo" sizes="40px" />
        <span>{{ chrome.siteName }}</span>
      </AppLink>
      <template v-if="chrome.nav.length">
        <a class="nav-toggle" v-bind="fallback.open">
          <span class="nav-toggle-icon" aria-hidden="true"></span>
          <span class="nav-toggle-label">{{ chrome.t.menu }}</span>
        </a>
        <a class="nav-toggle" v-bind="fallback.close">
          <span class="nav-toggle-icon" aria-hidden="true"></span>
          <span class="nav-toggle-label">{{ chrome.t.menu }}</span>
        </a>
        <button type="button" class="nav-toggle" data-lw-nav-toggle v-bind="toggleAttrs">
          <span class="nav-toggle-icon" aria-hidden="true"></span>
          <span class="nav-toggle-label">{{ chrome.t.menu }}</span>
        </button>
        <nav class="site-nav" :aria-label="chrome.t.menu" id="site-menu" data-lw-nav-menu>
          <ul role="list" data-lw-nav-list>
            <li v-for="link in chrome.nav" :key="link.href">
              <AppLink :href="link.href" :aria-current="link.href === currentPath ? 'page' : undefined">{{ link.label }}</AppLink>
            </li>
          </ul>
        </nav>
      </template>
      <div v-if="chrome.commerce || chrome.locales.length" class="header-actions">
        <a v-if="chrome.commerce" :href="CART_PATH" class="cart-link" :aria-current="currentPath === CART_PATH ? 'page' : undefined">
          Cart <span class="cart-link__count" data-lw-cart-count hidden></span>
        </a>
        <LocaleSwitcher :chrome="chrome" />
      </div>
    </div>
  </header>
</template>
