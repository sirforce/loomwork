<script setup lang="ts">
/** Packages with "from" prices and what is included, then add-ons with their prices. */
import { computed } from 'vue';
import { humanize } from '../../../shared/loomwork/content';
import { formatPrice } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';
import LwImage from '../LwImage.vue';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const list = (v: unknown) => ((Array.isArray(v) ? v : []) as Array<Record<string, any>>).filter((x) => x && typeof x === 'object');
const packages = computed(() => list(f.value.packages));
const addOns = computed(() => list(f.value.add_ons));
const human = (s: unknown) => (typeof s === 'string' ? humanize(s) : '');
</script>

<template>
  <section class="container packages">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ul class="package-grid" role="list" data-lightbox-group="">
      <li v-for="(p, i) in packages" :id="p.__anchor ?? undefined" :key="i" :class="['package', { 'package-featured': p.featured }]">
        <LwImage v-if="p.image" :image="p.image" class="package-image" sizes="(min-width: 1024px) 33vw, 100vw" lightbox />
        <div class="package-body">
          <p v-if="p.featured" class="badge badge-strong">Most booked</p>
          <h3 v-if="p.name">{{ p.name }}</h3>
          <p v-if="p.event_type" class="muted package-type">{{ human(p.event_type) }}</p>
          <p class="package-price">
            <span class="muted">From</span> <strong>{{ formatPrice(p.price_from, p.currency) }}</strong><span v-if="p.hours" class="muted"> · {{ p.hours }} hours</span>
          </p>
          <p v-if="p.summary">{{ p.summary }}</p>
          <ul v-if="Array.isArray(p.includes) && p.includes.length" class="package-includes">
            <li v-for="(inc, i) in p.includes" :key="i">{{ inc.item }}</li>
          </ul>
        </div>
      </li>
    </ul>
    <template v-if="addOns.length">
      <h3 class="addons-title">Add-ons</h3>
      <ul class="addons" role="list">
        <li v-for="(a, i) in addOns" :id="a.__anchor ?? undefined" :key="i" class="addon">
          <span class="addon-name">{{ a.name }}</span>
          <span class="addon-price">+{{ formatPrice(a.price, a.currency) }}{{ a.unit === 'per_hour' ? ' per hour' : '' }}</span>
          <span v-if="a.summary" class="addon-summary muted">{{ a.summary }}</span>
        </li>
      </ul>
    </template>
    <p v-if="f.note" class="muted">{{ f.note }}</p>
    <p v-if="f.cta_url && f.cta_label"><AppLink class="button" :href="f.cta_url">{{ f.cta_label }}</AppLink></p>
  </section>
</template>
