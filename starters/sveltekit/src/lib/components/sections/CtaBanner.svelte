<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
</script>

<section class="container">
  <div class="cta" data-background={f.background ?? 'primary'}>
    <h2>{f.heading}</h2>
    {#if f.text}<p>{f.text}</p>{/if}
    {#if f.button_url && f.button_label}<p><a href={f.button_url} class="button">{f.button_label}</a></p>{/if}
  </div>
</section>
