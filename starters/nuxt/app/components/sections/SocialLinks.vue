<script setup lang="ts">
/**
 * Links to the site's profiles elsewhere (spec 062, shared core social.ts): the section's own list (site paths
 * allowed, e.g. a newsletter form), else the site's social profiles. Nothing but the heading when neither has any.
 */
import { computed } from 'vue';
import type { SectionContext } from '../../../shared/loomwork/showcase';
import { socialLinks, socialLinksHtml } from '../../../shared/loomwork/social';
import type { SectionView } from '../../../shared/loomwork/types';
const props = withDefaults(defineProps<{ section: SectionView; ctx?: SectionContext }>(), { ctx: () => ({}) });
const f = computed(() => props.section.fields);
const html = computed(() => {
  const own = socialLinks(f.value.links, { allowPaths: true });
  const links = own.length ? own : (props.ctx.social ?? []);
  return socialLinksHtml(links, { className: 'lw-social--section', label: typeof f.value.heading === 'string' && f.value.heading ? f.value.heading : 'Social media' });
});
</script>

<template>
  <section class="container social">
    <h2 v-if="f.heading">{{ f.heading }}</h2>
    <p v-if="f.intro" class="muted">{{ f.intro }}</p>
    <div v-if="html" v-html="html" />
  </section>
</template>
