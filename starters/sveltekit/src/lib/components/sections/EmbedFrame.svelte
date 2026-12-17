<script lang="ts">
  /**
   * A third-party player behind consent: a click-to-load placeholder naming the platform until the visitor loads it
   * (once, or always with "Always load music players"), or allowed music players in the cookie settings.
   */
  import { onMount } from 'svelte';
  import type { Embed } from '#lib/loomwork/showcase';

  let { embed, profile }: { embed: Embed; profile?: string } = $props();
  let loaded = $state(false);
  let remember = $state(false);
  let mod: typeof import('#lib/loomwork/analytics-browser') | undefined;

  onMount(() => {
    const onConsent = (e: Event) => {
      const d = (e as CustomEvent<{ category: string; choice: string }>).detail;
      if (d?.category === 'embeds') loaded = d.choice === 'granted';
    };
    window.addEventListener('lw:consent', onConsent);
    import('#lib/loomwork/analytics-browser').then((m) => {
      mod = m;
      if (m.currentConsent('embeds') === 'granted') loaded = true;
    });
    return () => window.removeEventListener('lw:consent', onConsent);
  });

  function load() {
    if (remember) mod?.setConsent('granted', 'embeds');
    loaded = true;
  }
</script>

<div class="embed embed-{embed.provider}">
  {#if loaded}
    <iframe src={embed.src} title={embed.title} height={embed.height} loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>
  {:else}
    <div class="embed-placeholder" style="min-height: {embed.height}px">
      <p class="embed-name"><strong>{embed.name}</strong> player</p>
      <p class="muted">Loading it connects to {embed.name}, which sets cookies. Nothing is loaded until you choose.</p>
      <p><button type="button" class="button" onclick={load}>Load {embed.name} player</button></p>
      <label class="embed-remember"><input type="checkbox" bind:checked={remember} /> Always load music players on this site</label>
    </div>
  {/if}
  {#if profile}<p class="embed-profile"><a href={profile} rel="noopener" target="_blank">Open in {embed.name}</a></p>{/if}
</div>
