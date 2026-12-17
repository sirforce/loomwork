<script setup lang="ts">
/** A CMS form on a content page (the booking form). The page route loads it by `form_key`. */
import { computed } from 'vue';
import type { SectionContext } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import LoomworkForm from '../LoomworkForm.vue';

const props = withDefaults(defineProps<{ section: SectionView; ctx?: SectionContext }>(), { ctx: () => ({}) });
const f = computed(() => props.section.fields);
const form = computed(() => (typeof f.value.form_key === 'string' ? props.ctx.forms?.[f.value.form_key] : undefined));
</script>

<template>
  <section class="container narrow form-embed">
    <h2 v-if="f.heading">{{ f.heading }}</h2>
    <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    <p v-if="f.note" class="form-embed-note">{{ f.note }}</p>
    <LoomworkForm v-if="form" :form="form" :query="ctx.query ?? {}" :turnstile-site-key="ctx.turnstileSiteKey" :note="ctx.formNote" />
    <p v-else-if="typeof f.form_key === 'string'"><a class="button" :href="`/forms/${f.form_key}`">Open the form</a></p>
  </section>
</template>
