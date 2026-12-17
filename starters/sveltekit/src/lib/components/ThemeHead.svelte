<script lang="ts">
  /**
   * The site's theme in the head (spec 060): colour scheme and theme-color from the theme, the manifest, font
   * preloads and the token stylesheet. Without a theme: "light dark" and the stylesheet's own look.
   */
  import type { ThemeHead } from '#lib/loomwork/theme-head';

  let { theme }: { theme: ThemeHead } = $props();
  // themeCss() contains no "<" and no free text: every value was validated
  const style = $derived(theme.css ? `<style id="lw-theme">${theme.css}</style>` : '');
</script>

<svelte:head>
  <meta name="color-scheme" content={theme.colorScheme} />
  {#each theme.colors as c (c.content + (c.media ?? ''))}<meta name="theme-color" content={c.content} media={c.media} />{/each}
  <link rel="manifest" href="/manifest.webmanifest" />
  {#each theme.preloads as href (href)}<link rel="preload" {href} as="font" type="font/woff2" crossorigin="" />{/each}
  {@html style}
</svelte:head>
