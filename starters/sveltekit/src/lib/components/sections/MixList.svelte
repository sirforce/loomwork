<script lang="ts">
  /** A playlist of mix previews. Play hands the whole list to the persistent player (#lib/loomwork/player). */
  import { player } from '#lib/loomwork/player';
  import { formatTime } from '#lib/loomwork/player';
  import { trackFromMix, type SectionContext } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';
  import Waveform from '../Waveform.svelte';

  let { section, ctx = {} }: { section: SectionView; ctx?: SectionContext } = $props();
  const f = $derived(section.fields);
  const mixes = $derived(((f.mixes ?? []) as Array<Record<string, any>>).filter((m) => m && typeof m === 'object'));
  const tracks = $derived(mixes.map((m) => trackFromMix(m, ctx.siteName)).filter((t): t is NonNullable<typeof t> => !!t));
  const ps = $derived($player);
  const current = $derived(ps.queue[ps.index]?.src);
  const playing = (src: string) => current === src && (ps.status === 'playing' || ps.status === 'loading');

  function play(i: number) {
    const t = tracks[i]!;
    if (current === t.src) player.dispatch({ type: 'toggle' });
    else player.dispatch({ type: 'load', queue: tracks, index: i });
  }
</script>

<section class="container mix-list">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ol class="mixes" role="list">
    {#each tracks as t, i (t.src)}
      {@const m = mixes.find((x) => trackFromMix(x)?.src === t.src) ?? {}}
      <li class="mix" id={m.__anchor ?? undefined} class:mix-current={current === t.src}>
        {#if m.cover_image}<LwImage image={{ ...m.cover_image, alt: '' }} class="mix-cover" sizes="96px" />{/if}
        <button type="button" class="mix-play" onclick={() => play(i)} aria-pressed={playing(t.src)} aria-label="{playing(t.src) ? 'Pause' : 'Play'} {t.title}">
          <span aria-hidden="true">{playing(t.src) ? '❚❚' : '▶'}</span>
        </button>
        <div class="mix-body">
          <h3 class="mix-title">{t.title}</h3>
          <p class="mix-meta muted">
            {#if m.mood}<span>{m.mood}</span>{/if}
            {#if m.bpm}<span>{m.bpm} BPM</span>{/if}
            {#if t.duration}<span>{formatTime(t.duration)}</span>{/if}
          </p>
          {#if m.summary}<p class="mix-summary">{m.summary}</p>{/if}
          <Waveform levels={t.waveform ?? []} progress={current === t.src && ps.duration ? ps.position / ps.duration : 0} />
        </div>
      </li>
    {/each}
  </ol>
  {#if f.cta_url && f.cta_label}<p><a class="button button-secondary" href={f.cta_url}>{f.cta_label}</a></p>{/if}
</section>
