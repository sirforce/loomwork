<script lang="ts">
  import { page } from '$app/state';
  import ContentView from '#lib/components/ContentView.svelte';
  import SeoHead from '#lib/components/SeoHead.svelte';
  import SiteFooter from '#lib/components/SiteFooter.svelte';
  import SiteHeader from '#lib/components/SiteHeader.svelte';

  let { data } = $props();
</script>

{#if 'seo' in data.view}<SeoHead seo={data.view.seo} />{/if}

<SiteHeader chrome={data.chrome} currentPath={page.url.pathname} />
<main id="main" tabindex="-1">
  <ContentView view={data.view} chrome={data.chrome} forms={data.forms} formLinks={data.formLinks} site={data.site} query={data.query} />
</main>
<SiteFooter chrome={data.chrome} />
