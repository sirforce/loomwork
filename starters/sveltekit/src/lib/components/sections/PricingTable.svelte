<script lang="ts">
  /**
   * SaaS-style pricing plans: name, price, feature list and CTA. billing_note and annual_discount_label
   * are shown as helper copy, not as raw labelled facts.
   */
  import { formatPrice } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const plans = $derived(
    ((Array.isArray(f.plans) ? f.plans : []) as Array<Record<string, any>>).filter((p) => p && typeof p === 'object')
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

<section class="container pricing-table">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  {#if f.annual_discount_label}<p class="muted pricing-discount">{f.annual_discount_label}</p>{/if}
  <ul class="package-grid pricing-grid" role="list">
    {#each plans as p, i (i)}
      <li id={p.__anchor ?? p.slug ?? undefined} class="package plan" class:package-featured={p.highlighted || p.featured}>
        <div class="package-body">
          {#if p.highlighted || p.featured}<p class="badge badge-strong">Popular</p>{/if}
          {#if p.name}<h3>{p.name}</h3>{/if}
          {#if p.tagline}<p class="muted package-type">{p.tagline}</p>{/if}
          <p class="package-price"><strong>{priceLine(p)}</strong></p>
          {#if annualHint(p)}<p class="muted">{annualHint(p)}</p>{/if}
          {#if Array.isArray(p.features_included) && p.features_included.length}
            <ul class="package-includes">
              {#each p.features_included as feat, i (i)}<li>{feat}</li>{/each}
            </ul>
          {/if}
          {#if p.cta_url && p.cta_label}
            <p class="plan-cta"><a class="button" href={p.cta_url}>{p.cta_label}</a></p>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
  {#if f.billing_note}<p class="muted pricing-note">{f.billing_note}</p>{/if}
</section>
