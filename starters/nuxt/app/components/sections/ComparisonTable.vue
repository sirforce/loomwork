<script setup lang="ts">
/**
 * A comparison table: one column per product (`columns`, the first is the site's own and is marked), one row per
 * capability (`rows` of `capability`, `values` in column order, and an optional `note`), then a `footnote`.
 */
import { computed } from 'vue';
import type { SectionView } from '../../../shared/loomwork/types';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const strings = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : ''));
const columns = computed(() => strings(f.value.columns));
const rows = computed(() =>
  ((Array.isArray(f.value.rows) ? f.value.rows : []) as Array<Record<string, unknown>>)
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({ capability: typeof r.capability === 'string' ? r.capability : '', values: strings(r.values), note: typeof r.note === 'string' ? r.note : '' }))
);
const width = computed(() => Math.max(columns.value.length, ...rows.value.map((r) => r.values.length)));
</script>

<template>
  <section class="container comparison">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <div v-if="rows.length" class="comparison-scroll">
      <table class="comparison-table">
        <thead v-if="columns.length">
          <tr>
            <td></td>
            <th v-for="c in width" :key="c" scope="col" v-bind="c === 1 ? { class: 'comparison-us' } : {}">{{ columns[c - 1] ?? '' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rows" :key="i">
            <th scope="row">{{ r.capability }}<span v-if="r.note" class="comparison-note muted">{{ r.note }}</span></th>
            <td v-for="c in width" :key="c" v-bind="c === 1 ? { class: 'comparison-us' } : {}">{{ r.values[c - 1] ?? '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="f.footnote" class="muted comparison-footnote">{{ f.footnote }}</p>
  </section>
</template>
