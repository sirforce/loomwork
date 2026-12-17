<script lang="ts">
  /** Theme-night cards: image, name, tagline, description and a button that plays the night's sample mix. */
  import { player } from '#lib/loomwork/player';
  import { trackFromMix, type SectionContext } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';

  let { section, ctx = {} }: { section: SectionView; ctx?: SectionContext } = $props();
  const f = $derived(section.fields);
  const nights = $derived(((f.nights ?? []) as Array<Record<string, any>>).filter((n) => n && typeof n === 'object'));
  const ps = $derived($player);
  const current = $derived(ps.queue[ps.index]?.src);
  const isPlaying = (src?: string) => !!src && current === src && (ps.status === 'playing' || ps.status === 'loading');
  function play(mix: Record<string, any>) {
    const t = trackFromMix(mix, ctx.siteName);
    if (!t) return;
    if (current === t.src) player.dispatch({ type: 'toggle' });
    else player.dispatch({ type: 'load', queue: [t] });
  }
</script>

<section class="container theme-nights">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="theme-grid" role="list" data-lightbox-group="">
    {#each nights as n (n.slug ?? n.name)}
      {@const mix = n.mix && typeof n.mix === 'object' ? n.mix : null}
      {@const src = mix ? trackFromMix(mix)?.src : undefined}
      <li class="theme-card" id={n.__anchor ?? undefined}>
        {#if n.image}<LwImage image={n.image} class="theme-image" sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" lightbox />{/if}
        <div class="theme-body">
          <h3>{n.name}</h3>
          {#if n.tagline}<p class="theme-tagline">{n.tagline}</p>{/if}
          {#if n.description}<p class="muted">{n.description}</p>{/if}
          {#if mix && src}
            <p>
              <button type="button" class="button button-secondary" onclick={() => play(mix)} aria-pressed={isPlaying(src)}>
                {isPlaying(src) ? 'Pause' : 'Play'} the sample mix: {mix.title}
              </button>
            </p>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</section>
