<script lang="ts">
  /** Pages every site has without CMS content: /contact, /privacy, /demo and /forms/<key> (#lib/loomwork/site). */
  import type { FormPayload } from '#lib/loomwork/forms';
  import { demoSections, privacySections, type PublicSiteConfig } from '#lib/loomwork/site';
  import type { Chrome, View } from '#lib/loomwork/types';
  import LoomworkForm from './LoomworkForm.svelte';

  let {
    view,
    chrome,
    site,
    forms,
    query = {},
  }: { view: Extract<View, { kind: 'builtin' }>; chrome: Chrome; site: PublicSiteConfig; forms: Record<string, FormPayload>; query?: Record<string, string> } =
    $props();

  const text = $derived(
    view.page === 'privacy'
      ? privacySections({ siteName: chrome.siteName, demo: site.demo, analytics: site.analytics, turnstile: !!site.turnstileSiteKey, commerce: !!chrome.commerce, embeds: chrome.embeds })
      : view.page === 'demo'
        ? demoSections(chrome.siteName, query.action)
        : []
  );
  const form = $derived(view.formKey ? forms[view.formKey] : undefined);
  const note = $derived(
    site.demo && view.page === 'form' ? `This is a demo site. What you send here goes to the Loomwork team, not to ${chrome.siteName}, which is fictitious.` : undefined
  );
</script>

<header class="hero">
  <div class="container hero-inner">
    <div class="hero-text">
      <h1>{view.hero.title}</h1>
      {#if view.hero.subtitle}<p class="lead">{view.hero.subtitle}</p>{/if}
    </div>
  </div>
</header>
<div class="container narrow builtin">
  {#each text as s (s.heading)}
    <section class="prose">
      <h2>{s.heading}</h2>
      {#each s.paragraphs as p (p)}<p>{p}</p>{/each}
      {#if s.list}<ul>{#each s.list as item (item)}<li>{item}</li>{/each}</ul>{/if}
    </section>
  {/each}
  {#if view.page === 'demo'}
    <p class="actions">
      <a class="button" href="https://www.loomwork.link">Learn about Loomwork</a>
      <a class="button button-secondary" href={chrome.nav[0]?.href ?? '/'}>Back to {chrome.siteName}</a>
    </p>
  {/if}
  {#if form}<LoomworkForm {form} {query} turnstileSiteKey={site.turnstileSiteKey} {note} />{/if}
</div>
