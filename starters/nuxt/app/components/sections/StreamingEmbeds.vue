<script setup lang="ts">
/** Spotify and Mixcloud players (CMS fields hold their URLs), each behind a consent placeholder, with profile links. */
import { computed } from 'vue';
import { mixcloudEmbed, spotifyEmbed } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import EmbedFrame from './EmbedFrame.vue';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const spotify = computed(() => spotifyEmbed(f.value.spotify_url));
const mixcloud = computed(() => mixcloudEmbed(f.value.mixcloud_url));
/** https profile links, or a same-site path (demos point fake music links at /demo). */
const safe = (u: unknown) => (typeof u === 'string' && (/^https:\/\//.test(u) || (u.startsWith('/') && !u.startsWith('//'))) ? u : undefined);
const spotifyProfile = computed(() => safe(f.value.spotify_profile_url));
const mixcloudProfile = computed(() => safe(f.value.mixcloud_profile_url));
const labelFor = (href: string, service: string) => (href.startsWith('/') ? 'Why there is no streaming link' : `Listen on ${service}`);
</script>

<template>
  <section class="container streaming">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <div class="streaming-grid">
      <EmbedFrame v-if="spotify" :embed="spotify" :profile="spotifyProfile" />
      <p v-else-if="spotifyProfile"><a class="button button-secondary" :href="spotifyProfile">{{ labelFor(spotifyProfile, 'Spotify') }}</a></p>
      <EmbedFrame v-if="mixcloud" :embed="mixcloud" :profile="mixcloudProfile" />
      <p v-else-if="mixcloudProfile && mixcloudProfile !== spotifyProfile">
        <a class="button button-secondary" :href="mixcloudProfile">{{ labelFor(mixcloudProfile, 'Mixcloud') }}</a>
      </p>
    </div>
    <p v-if="f.note" class="muted streaming-note">{{ f.note }}</p>
  </section>
</template>
