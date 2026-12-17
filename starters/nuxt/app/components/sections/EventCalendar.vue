<script setup lang="ts">
/**
 * Upcoming events by month, each with schema.org Event JSON-LD and an "Add to calendar" .ics download, then the
 * dates that are already booked, on hold or taken by public events.
 */
import { computed } from 'vue';
import {
  AVAILABILITY_LABEL,
  availabilityDates,
  calendarMonths,
  eventIcs,
  eventJsonLd,
  formatPrice,
  icsDataUrl,
  jsonLdText,
  toCalendarEvent,
  type CalendarEvent,
  type SectionContext,
} from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';

const props = withDefaults(defineProps<{ section: SectionView; ctx?: SectionContext }>(), { ctx: () => ({}) });
const f = computed(() => props.section.fields);
const now = computed(() => (props.ctx.now ? new Date(props.ctx.now) : new Date()));
const events = computed(() => ((f.value.events ?? []) as Array<Record<string, any>>).map(toCalendarEvent).filter((e): e is CalendarEvent => !!e));
const months = computed(() => calendarMonths(events.value, now.value));
const dates = computed(() => availabilityDates((f.value.availability ?? []) as Array<Record<string, any>>, now.value));
const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...o }).format(new Date(iso));
// The event's own wall-clock time: the offset in the ISO string is the venue's.
const local = (iso: string, o: Intl.DateTimeFormatOptions) => {
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (o.hour && m) return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, +m[1]!, +m[2]!)));
  return new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...o }).format(new Date(iso.slice(0, 10)));
};
const SOLD: Record<string, string> = { SoldOut: 'Sold out', LimitedAvailability: 'Last tickets', PreOrder: 'On sale soon' };
const ics = (e: CalendarEvent) => icsDataUrl(eventIcs(e, { siteName: props.ctx.siteName ?? 'Events', siteUrl: props.ctx.siteUrl, stamp: now.value }));
const ld = (e: CalendarEvent) => jsonLdText(eventJsonLd(e, props.ctx.siteUrl));
</script>

<template>
  <section class="container calendar">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <template v-for="m in months" :key="m.label">
      <h3 class="calendar-month">{{ m.label }}</h3>
      <ul class="calendar-events" role="list">
        <li v-for="e in m.events" :key="e.slug" class="calendar-event">
          <p class="calendar-date" aria-hidden="true"><span>{{ local(e.start, { month: 'short' }) }}</span><strong>{{ local(e.start, { day: 'numeric' }) }}</strong></p>
          <div class="calendar-body">
            <h4><AppLink v-if="e.href" :href="e.href">{{ e.name }}</AppLink><template v-else>{{ e.name }}</template></h4>
            <p class="muted">
              <time :datetime="e.start">{{ local(e.start, { weekday: 'long', month: 'long', day: 'numeric' }) }}, {{ local(e.start, { hour: 'numeric' }) }}</time>
              <template v-if="e.location"> · {{ e.location }}</template>
              <template v-if="e.price !== undefined"> · from {{ formatPrice(e.price, e.currency) }}</template>
              <template v-if="e.availability && SOLD[e.availability]"> · <strong>{{ SOLD[e.availability] }}</strong></template>
            </p>
            <p v-if="e.summary">{{ e.summary }}</p>
            <p class="calendar-actions">
              <a v-if="f.show_ics !== false" class="button button-secondary" :href="ics(e)" :download="`${e.slug}.ics`">Add to calendar<span class="visually-hidden">: {{ e.name }}</span></a>
              <a v-if="e.url && e.availability !== 'SoldOut'" class="button" :href="e.url">Tickets<span class="visually-hidden"> for {{ e.name }}</span></a>
            </p>
          </div>
          <!-- Event JSON-LD: a raw <script> (Vue templates can't contain one); its text can't close the tag (jsonLdText) -->
          <div class="lw-json-ld" hidden v-html="`<script type=&quot;application/ld+json&quot;>${ld(e)}</` + 'script>'"></div>
        </li>
      </ul>
    </template>
    <p v-if="!months.length" class="muted">No public events are announced right now.</p>
    <template v-if="dates.length">
      <h3 class="calendar-month">Dates already taken</h3>
      <ul class="availability" role="list">
        <li v-for="d in dates" :id="`date-${d.date}`" :key="d.date" :class="['availability-date', `availability-${d.status}`]">
          <time :datetime="d.date">{{ day(d.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) }}</time>
          <span class="badge">{{ AVAILABILITY_LABEL[d.status] }}</span>
          <span v-if="d.label" class="muted">{{ d.label }}</span>
        </li>
      </ul>
    </template>
    <p v-if="f.cta_url && f.cta_label"><AppLink class="button" :href="f.cta_url">{{ f.cta_label }}</AppLink></p>
  </section>
</template>
