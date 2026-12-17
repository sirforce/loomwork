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
const safe = (u: unknown) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined);
</script>

<template>
  <section class="container streaming">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <div class="streaming-grid">
      <EmbedFrame v-if="spotify" :embed="spotify" :profile="safe(f.spotify_profile_url)" />
      <p v-else-if="safe(f.spotify_profile_url)"><a class="button button-secondary" :href="safe(f.spotify_profile_url)">Listen on Spotify</a></p>
      <EmbedFrame v-if="mixcloud" :embed="mixcloud" :profile="safe(f.mixcloud_profile_url)" />
      <p v-else-if="safe(f.mixcloud_profile_url)"><a class="button button-secondary" :href="safe(f.mixcloud_profile_url)">Listen on Mixcloud</a></p>
    </div>
    <p v-if="f.note" class="muted streaming-note">{{ f.note }}</p>
  </section>
</template>
