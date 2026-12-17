<script setup lang="ts">
/**
 * Analytics for the whole site (shared/loomwork/analytics.ts): head scripts for the enabled providers,
 * the cookie banner when GA4 or GTM is on (or music players need consent), and page views on client-side navigation.
 */
import { computed, onMounted } from 'vue';
import { analyticsHead, analyticsProviders, needsConsent, readConsent } from '../../shared/loomwork/analytics';
import type { PublicSiteConfig } from '../../shared/loomwork/site';
import ConsentBanner from './ConsentBanner.vue';

const props = withDefaults(defineProps<{ embeds?: string[] }>(), { embeds: () => [] });
const site = useState<PublicSiteConfig>('lw-site');
const cfg = computed(() => site.value?.analytics ?? {});
const consentCookie = useCookie<string | null>('lw_consent', { readonly: true });
const head = computed(() => analyticsHead(cfg.value, readConsent(`lw_consent=${consentCookie.value ?? ''}`)));
const cookieProviders = computed(() => analyticsProviders(cfg.value).filter((p) => p.cookies).map((p) => p.name));

useHead(() => ({
  script: head.value.scripts.map((s) => ({
    key: s.id,
    id: s.id,
    ...(s.src && { src: s.src }),
    ...(s.inline && { innerHTML: s.inline }),
    ...Object.fromEntries(Object.entries(s.attrs ?? {}).map(([k, v]) => [k, v === '' ? true : v])),
  })) as never[],
  noscript: head.value.gtmNoscript
    ? ([{ key: 'lw-gtm-ns', tagPosition: 'bodyOpen', innerHTML: `<iframe src="${head.value.gtmNoscript}" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe>` }] as never[])
    : [],
}));

const router = useRouter();
onMounted(async () => {
  const { installAnalytics, track, trackPageView } = await import('../../shared/loomwork/analytics-browser');
  await installAnalytics(cfg.value);
  // Share bar clicks (spec 062): /lw-share.js dispatches `lw:share`; track() applies the adapter and consent
  const w = window as Window & { __lwShareTracking?: boolean };
  if (!w.__lwShareTracking) {
    w.__lwShareTracking = true;
    window.addEventListener('lw:share', (e) => track('share', { ...((e as CustomEvent<Record<string, unknown>>).detail ?? {}) }));
  }
  router.afterEach((to, from) => {
    if (to.fullPath !== from.fullPath) setTimeout(trackPageView, 0);
  });
});
</script>

<template>
  <ConsentBanner v-if="needsConsent(cfg) || props.embeds.length" :providers="needsConsent(cfg) ? cookieProviders : []" :embeds="props.embeds" />
</template>
