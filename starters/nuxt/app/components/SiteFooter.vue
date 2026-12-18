<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { socialLinksHtml } from '../../shared/loomwork/social';
import type { Chrome } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import LocaleSwitcher from './LocaleSwitcher.vue';

const props = defineProps<{ chrome: Chrome }>();
// The site's social profiles (spec 062): shared-core markup, nothing when the site has none
const social = computed(() => socialLinksHtml(props.chrome.social ?? [], { className: 'lw-social--footer' }));
const year = new Date().getUTCFullYear();
const cookieSettings = () => window.dispatchEvent(new CustomEvent('lw:cookie-settings'));

onMounted(() => {
  try {
    const k = 'lw-sample-badge-dismissed';
    const r = document.querySelector<HTMLElement>('[data-lw-sample-badge]');
    if (!r) return;
    if (sessionStorage.getItem(k)) {
      r.hidden = true;
      return;
    }
    r.querySelector('[data-lw-sample-dismiss]')?.addEventListener('click', () => {
      sessionStorage.setItem(k, '1');
      r.hidden = true;
    });
  } catch {
    /* private mode / no sessionStorage */
  }
});
</script>

<template>
  <footer class="site-footer">
    <div class="container footer-inner">
      <nav :aria-label="chrome.siteName">
        <ul role="list" class="footer-links">
          <li v-for="link in chrome.footer" :key="link.href"><AppLink :href="link.href">{{ link.label }}</AppLink></li>
          <li><a href="/rss.xml">{{ chrome.t.rss }}</a></li>
        </ul>
      </nav>
      <div v-if="social" class="footer-social" v-html="social" />
      <LocaleSwitcher :chrome="chrome" />
      <nav v-if="chrome.notices" aria-label="About this site">
        <ul role="list" class="footer-links footer-project">
          <li v-for="link in chrome.notices.footerLinks" :key="link.href"><AppLink :href="link.href">{{ link.label }}</AppLink></li>
          <li v-if="chrome.notices.cookieSettings"><button type="button" class="link-button" @click="cookieSettings">Cookie settings</button></li>
        </ul>
      </nav>
      <p class="muted">© {{ year }} {{ chrome.legalName ?? chrome.siteName }}</p>
    </div>
  </footer>
  <section v-if="chrome.notices?.panel" class="lw-demo-panel" aria-labelledby="lw-demo-panel-title" data-lw-demo-panel v-html="chrome.notices.panel" />
  <aside v-if="chrome.notices?.badge" class="sample-badge-region" aria-label="Sample site" data-lw-sample-badge>
    <a class="sample-badge" :href="chrome.notices.badge.href" :aria-label="chrome.notices.badge.label">{{ chrome.notices.badge.text }}</a>
    <button type="button" class="sample-badge__dismiss" aria-label="Dismiss sample site badge" data-lw-sample-dismiss>×</button>
  </aside>
</template>
