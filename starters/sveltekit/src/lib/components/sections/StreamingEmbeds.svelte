<script lang="ts">
  /** Spotify and Mixcloud players (CMS fields hold their URLs), each behind a consent placeholder, with profile links. */
  import { mixcloudEmbed, spotifyEmbed } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import EmbedFrame from './EmbedFrame.svelte';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const spotify = $derived(spotifyEmbed(f.spotify_url));
  const mixcloud = $derived(mixcloudEmbed(f.mixcloud_url));
  const safe = (u: unknown) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined);
</script>

<section class="container streaming">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <div class="streaming-grid">
    {#if spotify}<EmbedFrame embed={spotify} profile={safe(f.spotify_profile_url)} />{:else if safe(f.spotify_profile_url)}<p><a class="button button-secondary" href={safe(f.spotify_profile_url)}>Listen on Spotify</a></p>{/if}
    {#if mixcloud}<EmbedFrame embed={mixcloud} profile={safe(f.mixcloud_profile_url)} />{:else if safe(f.mixcloud_profile_url)}<p><a class="button button-secondary" href={safe(f.mixcloud_profile_url)}>Listen on Mixcloud</a></p>{/if}
  </div>
  {#if f.note}<p class="muted streaming-note">{f.note}</p>{/if}
</section>
