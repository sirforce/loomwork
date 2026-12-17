<script lang="ts">
  /**
   * Video case studies: poster cards with the event and venue type; a card opens its film in a lightbox (<dialog>).
   * Without JavaScript the card links to the video file.
   */
  import { srcOf } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import { wrapHtmlImages } from '#lib/loomwork/lightbox';
  import LwImage from '../LwImage.svelte';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const studies = $derived(((f.studies ?? []) as Array<Record<string, any>>).filter((s) => s && typeof s === 'object'));
  const human = (s: unknown) => (typeof s === 'string' ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '');
  let dialog: HTMLDialogElement | undefined = $state();
  let open: Record<string, any> | null = $state(null);

  function show(e: MouseEvent, s: Record<string, any>) {
    if (!dialog?.showModal) return;
    e.preventDefault();
    open = s;
    dialog.showModal();
  }
  function close() {
    dialog?.close();
  }
</script>

<section class="container case-studies">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="case-grid" role="list" data-lightbox-group="">
    {#each studies as s (s.slug ?? s.title)}
      {@const video = srcOf(s.video_mp4)}
      <li class="case" id={s.__anchor ?? undefined}>
        {#if video}
          <a class="case-play" href={video} onclick={(e) => show(e, s)} aria-label="Play the film: {s.title}">
            {#if s.image}<LwImage image={s.image} class="case-image" sizes="(min-width: 1024px) 50vw, 100vw" />{/if}
            <span class="case-play-icon" aria-hidden="true">▶</span>
          </a>
        {:else if s.image}
          <LwImage image={s.image} class="case-image" sizes="(min-width: 1024px) 50vw, 100vw" lightbox />
        {/if}
        <div class="case-body">
          <p class="case-subtitle muted">{[human(s.event_type), s.venue_type, s.venue_name].filter(Boolean).join(' · ')}</p>
          <h3>{s.title}</h3>
          {#if s.summary}<p>{s.summary}</p>{/if}
          {#if s.story}<details><summary>The story</summary><div class="prose">{@html wrapHtmlImages(s.story)}</div></details>{/if}
        </div>
      </li>
    {/each}
  </ul>
  <dialog bind:this={dialog} class="lightbox" aria-label={open?.title ?? 'Video'} onclose={() => (open = null)}>
    {#if open}
      <!-- svelte-ignore a11y_media_has_caption (the case-study films are silent: no speech to caption) -->
      <video src={srcOf(open.video_mp4)} poster={srcOf(open.image)} controls autoplay playsinline preload="metadata"></video>
      <p class="lightbox-caption">{open.title}</p>
    {/if}
    <button type="button" class="lightbox-close button button-secondary" onclick={close}>Close</button>
  </dialog>
</section>
