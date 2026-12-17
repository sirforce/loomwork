<script lang="ts">
  /**
   * The persistent player bar (spec 059). Lives in the root layout, so it keeps playing across client-side
   * navigation. One <audio> element follows the player store (#lib/loomwork/player); the store follows the
   * element's events. Keyboard: every control is a button or a range input; Media Session API for the OS controls.
   */
  import { onMount } from 'svelte';
  import { formatTime, mediaSessionMetadata, player, type PlayerState } from '#lib/loomwork/player';
  import Waveform from './Waveform.svelte';

  let { siteName = '' }: { siteName?: string } = $props();
  let audio: HTMLAudioElement | undefined = $state();
  let ps: PlayerState = $state(player.getState());
  let lastSeek = 0;
  const track = $derived(ps.queue[ps.index]);
  const busy = $derived(ps.status === 'playing' || ps.status === 'loading');

  onMount(() => player.subscribe((s) => (ps = s)));

  // Follow the store: source, play/pause, seeks.
  $effect(() => {
    const el = audio;
    if (!el || !track) return;
    if (el.getAttribute('src') !== track.src) {
      el.src = track.src;
      el.load();
    }
    if (ps.status === 'loading') el.play().catch(() => player.dispatch({ type: 'media', event: 'pause' }));
    else if (ps.status === 'paused' && !el.paused) el.pause();
    if (ps.seekRequest !== lastSeek) {
      lastSeek = ps.seekRequest;
      if (Number.isFinite(ps.position)) el.currentTime = ps.position;
    }
  });

  // The operating system's media controls.
  $effect(() => {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!ms || !track || typeof MediaMetadata === 'undefined') return;
    ms.metadata = new MediaMetadata(mediaSessionMetadata(track, siteName));
    ms.playbackState = busy ? 'playing' : 'paused';
    const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* not supported */
      }
    };
    set('play', () => player.dispatch({ type: 'play' }));
    set('pause', () => player.dispatch({ type: 'pause' }));
    set('previoustrack', () => player.dispatch({ type: 'prev' }));
    set('nexttrack', ps.index < ps.queue.length - 1 ? () => player.dispatch({ type: 'next' }) : null);
    set('seekto', (d) => d.seekTime !== undefined && player.dispatch({ type: 'seek', position: d.seekTime }));
  });

  const media = (event: 'playing' | 'pause' | 'ended' | 'error') => () => player.dispatch({ type: 'media', event });
  const time = () => audio && player.dispatch({ type: 'time', position: audio.currentTime, duration: audio.duration });
</script>

<audio
  bind:this={audio}
  preload="none"
  onplaying={media('playing')}
  onpause={media('pause')}
  onended={media('ended')}
  onerror={media('error')}
  ontimeupdate={time}
  onloadedmetadata={time}
></audio>
{#if track}
  <section class="lw-player" aria-label="Audio player">
    <div class="container lw-player-inner">
      {#if track.cover}<img class="lw-player-cover" src={track.cover} alt="" width="48" height="48" />{/if}
      <p class="lw-player-title">
        <strong>{track.title}</strong>
        {#if track.artist}<span class="muted">{track.artist}</span>{/if}
      </p>
      <div class="lw-player-controls">
        <button type="button" class="lw-player-btn" onclick={() => player.dispatch({ type: 'prev' })} aria-label="Previous track or restart">⏮</button>
        <button type="button" class="lw-player-btn lw-player-main" onclick={() => player.dispatch({ type: 'toggle' })} aria-label={busy ? 'Pause' : 'Play'}>{busy ? '❚❚' : '▶'}</button>
        <button type="button" class="lw-player-btn" onclick={() => player.dispatch({ type: 'next' })} disabled={ps.index >= ps.queue.length - 1} aria-label="Next track">⏭</button>
      </div>
      <div class="lw-player-scrub">
        <Waveform levels={track.waveform ?? []} progress={ps.duration ? ps.position / ps.duration : 0} />
        <input
          type="range"
          min="0"
          max={Math.max(1, Math.round(ps.duration))}
          step="1"
          value={Math.round(ps.position)}
          aria-label="Seek"
          aria-valuetext="{formatTime(ps.position)} of {formatTime(ps.duration)}"
          oninput={(e) => player.dispatch({ type: 'seek', position: Number((e.currentTarget as HTMLInputElement).value) })}
        />
      </div>
      <p class="lw-player-time muted" aria-hidden="true">{formatTime(ps.position)} / {formatTime(ps.duration)}</p>
      <button type="button" class="lw-player-btn" onclick={() => { audio?.pause(); player.dispatch({ type: 'close' }); }} aria-label="Close the player">✕</button>
    </div>
    <p class="visually-hidden" aria-live="polite">{ps.status === 'error' ? ps.error : `Now playing: ${track.title}`}</p>
  </section>
{/if}
