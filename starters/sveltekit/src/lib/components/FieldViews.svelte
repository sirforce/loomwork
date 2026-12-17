<script lang="ts">
  /**
   * The generic renderer: shows any fields described by describeFields(), so page
   * types, collections and sections the starter doesn't know still render sensibly.
   * Short values are grouped into a definition list; the rest render in order.
   */
  import type { FieldView } from '#lib/loomwork/types';
  import CardGrid from './CardGrid.svelte';
  import FieldViews from './FieldViews.svelte';
  import LwImage from './LwImage.svelte';
  import SectionList from './SectionList.svelte';
  import { galleryCaption, wrapHtmlImages } from '#lib/loomwork/lightbox';

  let { views, nested = false }: { views: FieldView[]; nested?: boolean } = $props();
  const facts = $derived(views.filter((v) => v.type === 'text' || v.type === 'tags'));
  const rest = $derived(views.filter((v) => v.type !== 'text' && v.type !== 'tags'));
</script>

<div class="fields">
  {#if facts.length}
    <dl class="facts">
      {#each facts as v (v.key)}
        <div>
          <dt>{v.label}</dt>
          {#if v.type === 'text'}<dd>{v.text}</dd>
          {:else if v.type === 'tags'}<dd>{#each v.items as item}<span class="badge">{item}</span>{/each}</dd>{/if}
        </div>
      {/each}
    </dl>
  {/if}
  {#each rest as v (v.key)}
    {#if v.type === 'html'}
      <div class="field prose">
        {#if !nested && v.key !== 'body' && v.key !== 'description'}<h3>{v.label}</h3>{/if}
        <div>{@html wrapHtmlImages(v.html)}</div>
      </div>
    {:else if v.type === 'paragraph'}
      <p class="field field-text">{v.text}</p>
    {:else if v.type === 'link'}
      <p class="field"><a href={v.href} class="button button-secondary">{v.text}</a></p>
    {:else if v.type === 'image'}
      <figure class="field field-image"><LwImage image={v.image} lightbox />{#if v.caption}<figcaption>{v.caption}</figcaption>{/if}</figure>
    {:else if v.type === 'gallery'}
      <div class="field gallery-grid" class:logo-grid={v.logos} data-lightbox-group="">
        {#each v.images as img, i}<LwImage
            image={img}
            sizes={v.logos ? '160px' : '(min-width: 640px) 33vw, 100vw'}
            lightbox={v.logos ? false : { gallery: true, caption: v.captions?.[i] ?? galleryCaption(img.alt, v.label, i, v.images.length) }}
          />{/each}
      </div>
      {#if v.caption}<p class="section-caption">{v.caption}</p>{/if}
    {:else if v.type === 'cards'}
      <div class="field">
        {#if !nested}<h3>{v.label}</h3>{/if}
        <CardGrid cards={v.cards} />
      </div>
    {:else if v.type === 'list'}
      <div class="field">
        {#if !nested}<h3>{v.label}</h3>{/if}
        <svelte:element this={v.ordered ? 'ol' : 'ul'} class="repeater">
          {#each v.items as item, i}<li>{#if v.titles?.[i]}<p class="repeater__title">{v.titles[i]}</p>{/if}<FieldViews views={item} nested /></li>{/each}
        </svelte:element>
      </div>
    {:else if v.type === 'group'}
      <div class="field field-group">
        <h3>{v.label}</h3>
        <FieldViews views={v.fields} nested />
      </div>
    {:else if v.type === 'sections'}
      <SectionList sections={v.sections} />
    {/if}
  {/each}
</div>
