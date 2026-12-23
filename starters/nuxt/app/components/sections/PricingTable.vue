<script setup lang="ts">
/**
 * SaaS-style pricing plans: name, price, feature list and CTA. billing_note and annual_discount_label
 * are shown as helper copy, not as raw labelled facts.
 */
import { computed } from 'vue';
import { formatPrice } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const plans = computed(() =>
  ((Array.isArray(f.value.plans) ? f.value.plans : []) as Array<Record<string, any>>).filter((p) => p && typeof p === 'object')
);

function priceLine(p: Record<string, any>): string {
  if (typeof p.price_note === 'string' && p.price_note.trim()) return p.price_note;
  const monthly = p.monthly_price;
  if (typeof monthly === 'number') {
    if (monthly === 0) return 'Free';
    const unit = typeof p.billing_unit === 'string' && p.billing_unit ? p.billing_unit : 'per user / month';
    return `${formatPrice(monthly, p.currency)} ${unit}`;
  }
  return '';
}

function annualHint(p: Record<string, any>): string | null {
  if (typeof p.annual_price_per_month !== 'number' || p.annual_price_per_month <= 0) return null;
  if (typeof p.monthly_price !== 'number' || p.monthly_price <= 0) return null;
  if (p.annual_price_per_month >= p.monthly_price) return null;
  return `${formatPrice(p.annual_price_per_month, p.currency)} / month billed annually`;
}
</script>

<template>
  <section class="container pricing-table">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <p v-if="f.annual_discount_label" class="muted pricing-discount">{{ f.annual_discount_label }}</p>
    <ul class="package-grid pricing-grid" role="list">
      <li
        v-for="p in plans"
        :id="p.__anchor ?? p.slug ?? undefined"
        :key="p.slug ?? p.name"
        :class="['package', 'plan', { 'package-featured': p.highlighted || p.featured }]"
      >
        <div class="package-body">
          <p v-if="p.highlighted || p.featured" class="badge badge-strong">Popular</p>
          <h3 v-if="p.name">{{ p.name }}</h3>
          <p v-if="p.tagline" class="muted package-type">{{ p.tagline }}</p>
          <p class="package-price"><strong>{{ priceLine(p) }}</strong></p>
          <p v-if="annualHint(p)" class="muted">{{ annualHint(p) }}</p>
          <ul v-if="Array.isArray(p.features_included) && p.features_included.length" class="package-includes">
            <li v-for="(feat, i) in p.features_included" :key="i">{{ feat }}</li>
          </ul>
          <p v-if="p.cta_url && p.cta_label" class="plan-cta">
            <AppLink class="button" :href="p.cta_url">{{ p.cta_label }}</AppLink>
          </p>
        </div>
      </li>
    </ul>
    <p v-if="f.billing_note" class="muted pricing-note">{{ f.billing_note }}</p>
  </section>
</template>
