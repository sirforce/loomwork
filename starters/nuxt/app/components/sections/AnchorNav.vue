<script setup lang="ts">
/** A sticky in-page navigation for one-page layouts: links to section anchors (or other pages). */
import { computed } from 'vue';
import { anchorHref } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
const props = defineProps<{ section: SectionView }>();
const links = computed(() =>
  ((props.section.fields.links ?? []) as Array<{ label?: string; anchor?: string }>).flatMap((l) => {
    const href = anchorHref(l.anchor);
    return href && l.label ? [{ href, label: l.label }] : [];
  })
);
</script>

<template>
  <nav v-if="links.length" class="anchor-nav" :aria-label="section.fields.heading || 'On this page'">
    <ul role="list" class="container">
      <li v-for="l in links" :key="l.href"><a :href="l.href">{{ l.label }}</a></li>
    </ul>
  </nav>
</template>
