<script lang="ts">
  /**
   * Renders a component picker: the eight core sections and the showcase sections (spec 059) get their own
   * component, others the generic one. A section's id is its `anchor` field, or else its heading as a slug, for in-page links.
   */
  import type { Component } from 'svelte';
  import type { SectionContext } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  import { sectionIds, settingAttrs } from '#lib/loomwork/content';
  import DemoNotice from './DemoNotice.svelte';
  import AnchorNav from './sections/AnchorNav.svelte';
  import CaseStudies from './sections/CaseStudies.svelte';
  import ComparisonTable from './sections/ComparisonTable.svelte';
  import CtaBanner from './sections/CtaBanner.svelte';
  import EpkDownload from './sections/EpkDownload.svelte';
  import EventCalendar from './sections/EventCalendar.svelte';
  import FaqList from './sections/FaqList.svelte';
  import FeatureGrid from './sections/FeatureGrid.svelte';
  import FormEmbed from './sections/FormEmbed.svelte';
  import Gallery from './sections/Gallery.svelte';
  import GenericSection from './sections/GenericSection.svelte';
  import ImageText from './sections/ImageText.svelte';
  import MixList from './sections/MixList.svelte';
  import PricingPackages from './sections/PricingPackages.svelte';
  import PricingTable from './sections/PricingTable.svelte';
  import Quote from './sections/Quote.svelte';
  import RichText from './sections/RichText.svelte';
  import SocialLinks from './sections/SocialLinks.svelte';
  import Stats from './sections/Stats.svelte';
  import StreamingEmbeds from './sections/StreamingEmbeds.svelte';
  import Testimonials from './sections/Testimonials.svelte';
  import ThemeNights from './sections/ThemeNights.svelte';

  let { sections, ctx = {} }: { sections: SectionView[]; ctx?: SectionContext } = $props();
  const byType: Record<string, Component<{ section: SectionView; ctx?: SectionContext }>> = {
    rich_text: RichText,
    feature_grid: FeatureGrid,
    image_text: ImageText,
    gallery: Gallery,
    stats: Stats,
    quote: Quote,
    cta_banner: CtaBanner,
    faq_list: FaqList,
    anchor_nav: AnchorNav,
    mix_list: MixList,
    streaming_embeds: StreamingEmbeds,
    theme_nights: ThemeNights,
    pricing_packages: PricingPackages,
    pricing_table: PricingTable,
    comparison_table: ComparisonTable,
    event_calendar: EventCalendar,
    case_studies: CaseStudies,
    testimonials: Testimonials,
    epk_download: EpkDownload,
    form_embed: FormEmbed,
    social_links: SocialLinks,
  };
  const ids = $derived(sectionIds(sections));
</script>

<div class="sections">
  {#each sections as section, i (i)}
    {@const Section = byType[section.type] ?? GenericSection}
    {#if section.notice}<div class="container"><DemoNotice text={section.notice} /></div>{/if}
    <div class="section section-{section.type.replace(/_/g, '-')}" id={ids[i]} {...settingAttrs(section.settings)}><Section {section} {ctx} /></div>
  {/each}
</div>
