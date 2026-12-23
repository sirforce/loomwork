<script setup lang="ts">
/**
 * Renders a component picker: the eight core sections and the showcase sections (spec 059) get their own
 * component, others the generic one. A section's id is its `anchor` field, or else its heading as a slug, for in-page links.
 */
import { computed } from 'vue';
import type { SectionContext } from '../../shared/loomwork/showcase';
import type { SectionView } from '../../shared/loomwork/types';
import { sectionIds, settingAttrs } from '../../shared/loomwork/content';
import DemoNotice from './DemoNotice.vue';
import AnchorNav from './sections/AnchorNav.vue';
import CaseStudies from './sections/CaseStudies.vue';
import ComparisonTable from './sections/ComparisonTable.vue';
import CtaBanner from './sections/CtaBanner.vue';
import EpkDownload from './sections/EpkDownload.vue';
import EventCalendar from './sections/EventCalendar.vue';
import FaqList from './sections/FaqList.vue';
import FeatureGrid from './sections/FeatureGrid.vue';
import FormEmbed from './sections/FormEmbed.vue';
import Gallery from './sections/Gallery.vue';
import GenericSection from './sections/GenericSection.vue';
import ImageText from './sections/ImageText.vue';
import MixList from './sections/MixList.vue';
import PricingPackages from './sections/PricingPackages.vue';
import PricingTable from './sections/PricingTable.vue';
import Quote from './sections/Quote.vue';
import RichText from './sections/RichText.vue';
import SocialLinks from './sections/SocialLinks.vue';
import Stats from './sections/Stats.vue';
import StreamingEmbeds from './sections/StreamingEmbeds.vue';
import Testimonials from './sections/Testimonials.vue';
import ThemeNights from './sections/ThemeNights.vue';

const props = withDefaults(defineProps<{ sections: SectionView[]; ctx?: SectionContext }>(), { ctx: () => ({}) });
const ids = computed(() => sectionIds(props.sections));
const byType: Record<string, unknown> = {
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
// Sections that take the page context (site name, forms, query).
const withCtx = new Set(['mix_list', 'theme_nights', 'event_calendar', 'form_embed', 'social_links']);
</script>

<template>
  <div class="sections">
    <template v-for="(section, i) in sections" :key="i">
      <div v-if="section.notice" class="container"><DemoNotice :text="section.notice" /></div>
      <div :id="ids[i]" :class="['section', `section-${section.type.replace(/_/g, '-')}`]" v-bind="settingAttrs(section.settings)">
        <component :is="byType[section.type] ?? GenericSection" :section="section" v-bind="withCtx.has(section.type) ? { ctx } : {}" />
      </div>
    </template>
  </div>
</template>
