<script lang="ts">
  /** Spotify and Mixcloud players (CMS fields hold their URLs), each behind a consent placeholder, with profile links. */
  import { mixcloudEmbed, spotifyEmbed } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import EmbedFrame from './EmbedFrame.svelte';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const spotify = $derived(spotifyEmbed(f.spotify_url));
  const mixcloud = $derived(mixcloudEmbed(f.mixcloud_url));
  /** https profile links, or a same-site path (demos point fake music links at /demo). */
  const safe = (u: unknown) => (typeof u === 'string' && (/^https:\/\//.test(u) || (u.startsWith('/') && !u.startsWith('//'))) ? u : undefined);
  const spotifyProfile = $derived(safe(f.spotify_profile_url));
  const mixcloudProfile = $derived(safe(f.mixcloud_profile_url));
  const labelFor = (href: string, service: string) => (href.startsWith('/') ? 'Why there is no streaming link' : `Listen on ${service}`);
</script>

<section class="container streaming">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <div class="streaming-grid">
    {#if spotify}
      <EmbedFrame embed={spotify} profile={spotifyProfile} />
    {:else if spotifyProfile}
      <p><a class="button button-secondary" href={spotifyProfile}>{labelFor(spotifyProfile, 'Spotify')}</a></p>
    {/if}
    {#if mixcloud}
      <EmbedFrame embed={mixcloud} profile={mixcloudProfile} />
    {:else if mixcloudProfile && mixcloudProfile !== spotifyProfile}
      <p><a class="button button-secondary" href={mixcloudProfile}>{labelFor(mixcloudProfile, 'Mixcloud')}</a></p>
    {/if}
  </div>
  {#if f.note}<p class="muted streaming-note">{f.note}</p>{/if}
</section>
