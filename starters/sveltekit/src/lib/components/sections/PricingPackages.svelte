<script lang="ts">
  /** Packages with "from" prices and what is included, then add-ons with their prices. */
  import { humanize } from '#lib/loomwork/content';
  import { formatPrice } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const list = (v: unknown) => ((Array.isArray(v) ? v : []) as Array<Record<string, any>>).filter((x) => x && typeof x === 'object');
  const packages = $derived(list(f.packages));
  const addOns = $derived(list(f.add_ons));
  const human = (s: unknown) => (typeof s === 'string' ? humanize(s) : '');
</script>

<section class="container packages">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="package-grid" role="list" data-lightbox-group="">
    {#each packages as p, i (i)}
      <li class="package" class:package-featured={p.featured} id={p.__anchor ?? undefined}>
        {#if p.image}<LwImage image={p.image} class="package-image" sizes="(min-width: 1024px) 33vw, 100vw" lightbox />{/if}
        <div class="package-body">
          {#if p.featured}<p class="badge badge-strong">Most booked</p>{/if}
          {#if p.name}<h3>{p.name}</h3>{/if}
          {#if p.event_type}<p class="muted package-type">{human(p.event_type)}</p>{/if}
          <p class="package-price"><span class="muted">From</span> <strong>{formatPrice(p.price_from, p.currency)}</strong>{#if p.hours}<span class="muted"> · {p.hours} hours</span>{/if}</p>
          {#if p.summary}<p>{p.summary}</p>{/if}
          {#if Array.isArray(p.includes) && p.includes.length}
            <ul class="package-includes">{#each p.includes as inc}<li>{inc.item}</li>{/each}</ul>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
  {#if addOns.length}
    <h3 class="addons-title">Add-ons</h3>
    <ul class="addons" role="list">
      {#each addOns as a, i (i)}
        <li class="addon" id={a.__anchor ?? undefined}>
          <span class="addon-name">{a.name}</span>
          <span class="addon-price">+{formatPrice(a.price, a.currency)}{a.unit === 'per_hour' ? ' per hour' : ''}</span>
          {#if a.summary}<span class="addon-summary muted">{a.summary}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if f.note}<p class="muted">{f.note}</p>{/if}
  {#if f.cta_url && f.cta_label}<p><a class="button" href={f.cta_url}>{f.cta_label}</a></p>{/if}
</section>
