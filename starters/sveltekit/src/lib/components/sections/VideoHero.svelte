<script lang="ts">
  /**
   * A full-bleed background video behind the page hero (autoplay, muted, loop, playsinline, poster). The server and
   * visitors who prefer reduced motion or save data get the poster only; the video is added after hydration
   * otherwise, and a button pauses it (WCAG 2.2.2).
   */
  import { onMount, untrack } from 'svelte';
  import { heroMotionAllowed, videoSources } from '#lib/loomwork/showcase';
  import type { Hero, SectionView } from '#lib/loomwork/types';
  import DemoNotice from '../DemoNotice.svelte';

  let { section, hero, motion = false }: { section: SectionView; hero: Hero; motion?: boolean } = $props();
  const f = $derived(section.fields);
  const sources = $derived(videoSources(f));
  const poster = $derived(f.poster && typeof f.poster === 'object' ? f.poster : hero.image);
  // `motion` lets a test (or a site that knows better) render the video on the server.
  let play = $state(untrack(() => motion));
  let paused = $state(false);
  let video: HTMLVideoElement | undefined = $state();

  onMount(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    const update = () => (play = heroMotionAllowed({ reducedMotion: !!reduce?.matches, saveData }));
    update();
    reduce?.addEventListener?.('change', update);
    return () => reduce?.removeEventListener?.('change', update);
  });

  function toggle() {
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
      paused = false;
    } else {
      video.pause();
      paused = true;
    }
  }
</script>

<header class="video-hero">
  <div class="video-hero-media">
    {#if poster}<img class="video-hero-poster" src={poster.src} alt="" width={poster.width} height={poster.height} fetchpriority="high" decoding="async" />{/if}
    {#if play && sources.length}
      <video bind:this={video} class="video-hero-video" autoplay muted loop playsinline preload="metadata" poster={poster?.src} aria-hidden="true" tabindex="-1">
        {#each sources as s (s.src)}<source src={s.src} type={s.type} media={s.media} />{/each}
      </video>
    {/if}
  </div>
  <div class="container video-hero-inner">
    {#if f.eyebrow}<p class="video-hero-eyebrow">{f.eyebrow}</p>{/if}
    <h1>{hero.title}</h1>
    {#if hero.subtitle}<p class="lead">{hero.subtitle}</p>{/if}
    {#if hero.actions.length}
      <p class="actions">
        {#each hero.actions as a, i (a.href)}<a href={a.href} class="button" class:button-secondary={i > 0}>{a.label}</a>{/each}
      </p>
    {/if}
    <DemoNotice text={hero.notice} />
    {#if f.caption || poster?.alt}<p class="visually-hidden">{f.caption || poster?.alt}</p>{/if}
  </div>
  {#if play && sources.length}
    <button type="button" class="video-hero-toggle" onclick={toggle} aria-pressed={paused}>{paused ? 'Play background video' : 'Pause background video'}</button>
  {/if}
</header>
