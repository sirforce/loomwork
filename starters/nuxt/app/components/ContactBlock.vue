<script setup lang="ts">
/** Contact details from the CMS, and the CMS `contact` form (or the built-in one), posted through this site's server. */
import type { FormPayload } from '../../shared/loomwork/forms';
import type { ContactView } from '../../shared/loomwork/types';
import LoomworkForm from './LoomworkForm.vue';
import LwImage from './LwImage.vue';

defineProps<{ contact: ContactView; t: Record<string, string>; form?: FormPayload; query?: Record<string, string>; turnstileSiteKey?: string; note?: string }>();
</script>

<template>
  <section class="container contact">
    <dl class="contact-details">
      <div v-if="contact.email">
        <dt>{{ t.email }}</dt>
        <dd><a :href="`mailto:${contact.email}`">{{ contact.email }}</a></dd>
      </div>
      <div v-if="contact.phone">
        <dt>{{ t.phone }}</dt>
        <dd><a :href="`tel:${contact.phone.replace(/[^+\d]/g, '')}`">{{ contact.phone }}</a></dd>
      </div>
      <div v-if="contact.address">
        <dt>{{ t.address }}</dt>
        <dd class="pre-line">{{ contact.address }}</dd>
      </div>
      <div v-if="contact.hours">
        <dt>{{ t.hours }}</dt>
        <dd class="pre-line">{{ contact.hours }}</dd>
      </div>
    </dl>
    <LoomworkForm
      v-if="contact.form && form"
      :form="form"
      :query="query"
      :turnstile-site-key="turnstileSiteKey"
      :heading="contact.form.heading"
      :intro="contact.form.intro"
      :note="note"
    />
    <LwImage v-if="contact.map" :image="contact.map" class="contact-map" lightbox />
  </section>
</template>
