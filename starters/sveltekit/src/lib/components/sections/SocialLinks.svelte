<script lang="ts">
  /**
   * Links to the site's profiles elsewhere (spec 062, shared core social.ts): the section's own list (site paths
   * allowed, e.g. a newsletter form), else the site's social profiles. Nothing but the heading when neither has any.
   */
  import type { SectionContext } from '#lib/loomwork/showcase';
  import { socialLinks, socialLinksHtml } from '#lib/loomwork/social';
  import type { SectionView } from '#lib/loomwork/types';
  let { section, ctx = {} }: { section: SectionView; ctx?: SectionContext } = $props();
  const f = $derived(section.fields);
  const html = $derived.by(() => {
    const own = socialLinks(f.links, { allowPaths: true });
    const links = own.length ? own : (ctx.social ?? []);
    return socialLinksHtml(links, { className: 'lw-social--section', label: typeof f.heading === 'string' && f.heading ? f.heading : 'Social media' });
  });
</script>

<section class="container social">
  {#if f.heading}<h2>{f.heading}</h2>{/if}
  {#if f.intro}<p class="muted">{f.intro}</p>{/if}
  {#if html}<div>{@html html}</div>{/if}
</section>
