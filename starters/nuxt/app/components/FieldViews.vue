<script setup lang="ts">
/**
 * The generic renderer: shows any fields described by describeFields(), so page
 * types, collections and sections the starter doesn't know still render sensibly.
 * Short values are grouped into a definition list; the rest render in order.
 */
import { computed } from 'vue';
import type { FieldView } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import CardGrid from './CardGrid.vue';
import LwImage from './LwImage.vue';
import SectionList from './SectionList.vue';
import { galleryCaption, wrapHtmlImages } from '../../shared/loomwork/lightbox';

const props = defineProps<{ views: FieldView[]; nested?: boolean }>();
const facts = computed(() => props.views.filter((v) => v.type === 'text' || v.type === 'tags'));
const rest = computed(() => props.views.filter((v) => v.type !== 'text' && v.type !== 'tags'));
</script>

<template>
  <div class="fields">
    <dl v-if="facts.length" class="facts">
      <div v-for="v in facts" :key="v.key">
        <dt>{{ v.label }}</dt>
        <dd v-if="v.type === 'text'">{{ v.text }}</dd>
        <dd v-else-if="v.type === 'tags'">
          <span v-for="item in v.items" :key="item" class="badge">{{ item }}</span>
        </dd>
      </div>
    </dl>
    <template v-for="v in rest" :key="v.key">
      <div v-if="v.type === 'html'" class="field prose">
        <h3 v-if="!nested && v.key !== 'body' && v.key !== 'description'">{{ v.label }}</h3>
        <div v-html="wrapHtmlImages(v.html)" />
      </div>
      <p v-else-if="v.type === 'paragraph'" class="field field-text">{{ v.text }}</p>
      <p v-else-if="v.type === 'link'" class="field"><AppLink :href="v.href" class="button button-secondary">{{ v.text }}</AppLink></p>
      <figure v-else-if="v.type === 'image'" class="field field-image">
        <LwImage :image="v.image" lightbox />
        <figcaption v-if="v.caption">{{ v.caption }}</figcaption>
      </figure>
      <template v-else-if="v.type === 'gallery'">
        <div :class="['field', 'gallery-grid', v.logos && 'logo-grid']" data-lightbox-group="">
          <LwImage
            v-for="(img, i) in v.images"
            :key="i"
            :image="img"
            :sizes="v.logos ? '160px' : '(min-width: 640px) 33vw, 100vw'"
            :lightbox="v.logos ? false : { gallery: true, caption: v.captions?.[i] ?? galleryCaption(img.alt, v.label, i, v.images.length) }"
          />
        </div>
        <p v-if="v.caption" class="section-caption">{{ v.caption }}</p>
      </template>
      <div v-else-if="v.type === 'cards'" class="field">
        <h3 v-if="!nested">{{ v.label }}</h3>
        <CardGrid :cards="v.cards" heading-level="h3" />
      </div>
      <div v-else-if="v.type === 'list'" class="field">
        <h3 v-if="!nested">{{ v.label }}</h3>
        <component :is="v.ordered ? 'ol' : 'ul'" class="repeater">
          <li v-for="(item, i) in v.items" :key="i">
            <p v-if="v.titles?.[i]" class="repeater__title">{{ v.titles[i] }}</p>
            <FieldViews :views="item" nested />
          </li>
        </component>
      </div>
      <div v-else-if="v.type === 'group'" class="field field-group">
        <h3>{{ v.label }}</h3>
        <FieldViews :views="v.fields" nested />
      </div>
      <SectionList v-else-if="v.type === 'sections'" :sections="v.sections" />
    </template>
  </div>
</template>
