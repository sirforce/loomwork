<script lang="ts">
  /** Language links from the item's hreflang alternates (and the site's locales for this path). */
  import type { Chrome } from '#lib/loomwork/types';
  let { chrome }: { chrome: Chrome } = $props();
</script>

{#if chrome.locales.length}
  <ul class="locales" role="list" aria-label={chrome.t.language}>
    {#each chrome.locales as l (l.locale)}
      <li>
        <a href={l.href} hreflang={l.locale} lang={l.locale} aria-current={l.current ? 'true' : undefined} data-sveltekit-reload>
          {chrome.t[`locale:${l.locale}`] ?? l.locale}
        </a>
      </li>
    {/each}
  </ul>
{/if}
