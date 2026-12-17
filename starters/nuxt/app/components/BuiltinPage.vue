<script setup lang="ts">
/** Pages every site has without CMS content: /contact, /privacy, /demo and /forms/<key> (shared/loomwork/site.ts). */
import { computed } from 'vue';
import type { FormPayload } from '../../shared/loomwork/forms';
import { demoSections, privacySections, type PublicSiteConfig } from '../../shared/loomwork/site';
import type { Chrome, View } from '../../shared/loomwork/types';
import LoomworkForm from './LoomworkForm.vue';

const props = defineProps<{
  view: Extract<View, { kind: 'builtin' }>;
  chrome: Chrome;
  site: PublicSiteConfig;
  forms: Record<string, FormPayload>;
  query?: Record<string, string>;
}>();

const text = computed(() =>
  props.view.page === 'privacy'
    ? privacySections({ siteName: props.chrome.siteName, demo: props.site.demo, analytics: props.site.analytics, turnstile: !!props.site.turnstileSiteKey, commerce: !!props.chrome.commerce, embeds: props.chrome.embeds })
    : props.view.page === 'demo'
      ? demoSections(props.chrome.siteName, props.query?.action)
      : []
);
const form = computed(() => (props.view.formKey ? props.forms[props.view.formKey] : undefined));
const note = computed(() =>
  props.site.demo ? `This is a demo site. What you send here goes to the Loomwork team, not to ${props.chrome.siteName}, which is fictitious.` : undefined
);
</script>

<template>
  <header class="hero">
    <div class="container hero-inner">
      <div class="hero-text">
        <h1>{{ view.hero.title }}</h1>
        <p v-if="view.hero.subtitle" class="lead">{{ view.hero.subtitle }}</p>
      </div>
    </div>
  </header>
  <div class="container narrow builtin">
    <section v-for="s in text" :key="s.heading" class="prose">
      <h2>{{ s.heading }}</h2>
      <p v-for="p in s.paragraphs" :key="p">{{ p }}</p>
      <ul v-if="s.list"><li v-for="item in s.list" :key="item">{{ item }}</li></ul>
    </section>
    <p v-if="view.page === 'demo'" class="actions">
      <a class="button" href="https://www.loomwork.link">Learn about Loomwork</a>
      <a class="button button-secondary" :href="chrome.nav[0]?.href ?? '/'">Back to {{ chrome.siteName }}</a>
    </p>
    <LoomworkForm v-if="form" :form="form" :query="query" :turnstile-site-key="site.turnstileSiteKey" :note="view.page === 'form' ? note : undefined" />
  </div>
</template>
