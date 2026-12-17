<script lang="ts">
  /** Contact details from the CMS, and the CMS `contact` form (or the built-in one), posted through this site's server. */
  import type { FormPayload } from '#lib/loomwork/forms';
  import type { ContactView } from '#lib/loomwork/types';
  import LoomworkForm from './LoomworkForm.svelte';
  import LwImage from './LwImage.svelte';

  let {
    contact,
    t,
    form,
    query = {},
    turnstileSiteKey,
    note,
  }: { contact: ContactView; t: Record<string, string>; form?: FormPayload; query?: Record<string, string>; turnstileSiteKey?: string; note?: string } =
    $props();
</script>

<section class="container contact">
  <dl class="contact-details">
    {#if contact.email}<div><dt>{t.email}</dt><dd><a href="mailto:{contact.email}">{contact.email}</a></dd></div>{/if}
    {#if contact.phone}<div><dt>{t.phone}</dt><dd><a href="tel:{contact.phone.replace(/[^+\d]/g, '')}">{contact.phone}</a></dd></div>{/if}
    {#if contact.address}<div><dt>{t.address}</dt><dd class="pre-line">{contact.address}</dd></div>{/if}
    {#if contact.hours}<div><dt>{t.hours}</dt><dd class="pre-line">{contact.hours}</dd></div>{/if}
  </dl>
  {#if contact.form && form}
    <LoomworkForm {form} {query} {turnstileSiteKey} heading={contact.form.heading} intro={contact.form.intro} {note} />
  {/if}
  {#if contact.map}<LwImage image={contact.map} class="contact-map" lightbox />{/if}
</section>
