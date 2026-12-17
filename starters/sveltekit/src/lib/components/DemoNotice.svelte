<script lang="ts">
  /** "Fictitious, for demonstration only": next to prices, menus, plans, bookings, events and jobs on demos. */
  let { text }: { text?: string } = $props();
</script>

{#if text}<p class="demo-notice"><span aria-hidden="true">ⓘ </span>{text}</p>{/if}
