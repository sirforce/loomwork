<script setup lang="ts">
/**
 * Cookie consent per category (shared/loomwork/analytics): analytics that set cookies (GA4, GTM) and music players
 * that set cookies when loaded (Spotify, Mixcloud). Shown by itself until the visitor chooses when an analytics
 * provider needs consent; "Cookie settings" in the footer opens it any time. Nothing in a category loads before
 * it is allowed (Google Consent Mode v2 defaults: denied; players show a click-to-load placeholder).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { ConsentCategory } from '../../shared/loomwork/analytics';

const props = withDefaults(defineProps<{ providers?: string[]; embeds?: string[] }>(), { providers: () => [], embeds: () => [] });
const categories = computed(() => [
  ...(props.providers.length ? [{ id: 'analytics' as const, label: 'Analytics', text: `${props.providers.join(' and ')} measure visits with cookies.` }] : []),
  ...(props.embeds.length ? [{ id: 'embeds' as const, label: 'Music players', text: `${props.embeds.join(' and ')} players set their own cookies when they load.` }] : []),
]);
const open = ref(false);
const settings = ref(false);
const chosen = reactive<Record<string, boolean>>({});
const panel = ref<HTMLElement | null>(null);
let mod: typeof import('../../shared/loomwork/analytics-browser') | undefined;

async function show(asSettings: boolean) {
  settings.value = asSettings;
  for (const c of categories.value) chosen[c.id] = mod?.currentConsent(c.id) === 'granted';
  open.value = true;
  if (asSettings) {
    await nextTick();
    panel.value?.focus();
  }
}
const reopen = () => show(true);

onMounted(async () => {
  mod = await import('../../shared/loomwork/analytics-browser');
  if (props.providers.length && mod.currentConsent('analytics') === 'unset') show(false);
  window.addEventListener('lw:cookie-settings', reopen);
});
onBeforeUnmount(() => window.removeEventListener('lw:cookie-settings', reopen));

function save(all?: boolean) {
  for (const c of categories.value) mod?.setConsent((all ?? !!chosen[c.id]) ? 'granted' : 'denied', c.id as ConsentCategory);
  open.value = false;
}
</script>

<template>
  <section v-if="open" ref="panel" class="consent" aria-labelledby="lw-consent-title" tabindex="-1">
    <div class="container consent-inner">
      <div>
        <h2 id="lw-consent-title" class="consent-title">Cookies</h2>
        <p>
          <template v-if="providers.length">With your permission, this site uses {{ providers.join(' and ') }} to measure visits, which sets cookies. </template>
          <template v-if="embeds.length">{{ embeds.join(' and ') }} players set cookies only when they load. </template>
          Nothing is loaded unless you allow it. <a href="/privacy">Privacy</a>
        </p>
        <fieldset v-if="settings && categories.length > 1" class="consent-categories">
          <legend class="visually-hidden">Choose by category</legend>
          <label v-for="c in categories" :key="c.id"><input v-model="chosen[c.id]" type="checkbox" /> <strong>{{ c.label }}</strong> <span class="muted">{{ c.text }}</span></label>
        </fieldset>
      </div>
      <p class="consent-actions">
        <button type="button" class="button" @click="save(true)">Accept{{ categories.length > 1 ? ' all' : '' }}</button>
        <button type="button" class="button button-secondary" @click="save(false)">Reject{{ categories.length > 1 ? ' all' : '' }}</button>
        <button v-if="settings && categories.length > 1" type="button" class="button button-secondary" @click="save()">Save choices</button>
      </p>
    </div>
  </section>
</template>
