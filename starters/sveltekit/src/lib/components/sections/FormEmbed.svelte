<script lang="ts">
  /** A CMS form on a content page (the booking form). The page route loads it by `form_key`. */
  import type { SectionContext } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import LoomworkForm from '../LoomworkForm.svelte';

  let { section, ctx = {} }: { section: SectionView; ctx?: SectionContext } = $props();
  const f = $derived(section.fields);
  const form = $derived(typeof f.form_key === 'string' ? ctx.forms?.[f.form_key] : undefined);
</script>

<section class="container narrow form-embed">
  {#if f.heading}<h2>{f.heading}</h2>{/if}
  {#if f.intro}<p class="lead">{f.intro}</p>{/if}
  {#if f.note}<p class="form-embed-note">{f.note}</p>{/if}
  {#if form}
    <LoomworkForm {form} query={ctx.query ?? {}} turnstileSiteKey={ctx.turnstileSiteKey} note={ctx.formNote} />
  {:else if typeof f.form_key === 'string'}
    <p><a class="button" href="/forms/{f.form_key}">Open the form</a></p>
  {/if}
</section>
