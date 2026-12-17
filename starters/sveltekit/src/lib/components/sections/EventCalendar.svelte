<script lang="ts">
  /**
   * Upcoming events by month, each with schema.org Event JSON-LD and an "Add to calendar" .ics download, then the
   * dates that are already booked, on hold or taken by public events.
   */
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
  } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';

  let { section, ctx = {} }: { section: SectionView; ctx?: SectionContext } = $props();
  const f = $derived(section.fields);
  const now = $derived(ctx.now ? new Date(ctx.now) : new Date());
  const events = $derived(((f.events ?? []) as Array<Record<string, any>>).map(toCalendarEvent).filter((e): e is CalendarEvent => !!e));
  const months = $derived(calendarMonths(events, now));
  const dates = $derived(availabilityDates((f.availability ?? []) as Array<Record<string, any>>, now));
  const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...o }).format(new Date(iso));
  const local = (iso: string, o: Intl.DateTimeFormatOptions) => {
    // Show the event's own wall-clock time: the offset in the ISO string is the venue's.
    const m = /T(\d{2}):(\d{2})/.exec(iso);
    if (o.hour && m) return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, +m[1]!, +m[2]!)));
    return new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...o }).format(new Date(iso.slice(0, 10)));
  };
  const SOLD: Record<string, string> = { SoldOut: 'Sold out', LimitedAvailability: 'Last tickets', PreOrder: 'On sale soon' };
  const ics = (e: CalendarEvent) => icsDataUrl(eventIcs(e, { siteName: ctx.siteName ?? 'Events', siteUrl: ctx.siteUrl, stamp: now }));
</script>

<section class="container calendar">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  {#each months as m (m.label)}
    <h3 class="calendar-month">{m.label}</h3>
    <ul class="calendar-events" role="list">
      {#each m.events as e (e.slug)}
        <li class="calendar-event">
          <p class="calendar-date" aria-hidden="true"><span>{local(e.start, { month: 'short' })}</span><strong>{local(e.start, { day: 'numeric' })}</strong></p>
          <div class="calendar-body">
            <h4>{#if e.href}<a href={e.href}>{e.name}</a>{:else}{e.name}{/if}</h4>
            <p class="muted">
              <time datetime={e.start}>{local(e.start, { weekday: 'long', month: 'long', day: 'numeric' })}, {local(e.start, { hour: 'numeric' })}</time>
              {#if e.location} · {e.location}{/if}
              {#if e.price !== undefined} · from {formatPrice(e.price, e.currency)}{/if}
              {#if e.availability && SOLD[e.availability]} · <strong>{SOLD[e.availability]}</strong>{/if}
            </p>
            {#if e.summary}<p>{e.summary}</p>{/if}
            <p class="calendar-actions">
              {#if f.show_ics !== false}<a class="button button-secondary" href={ics(e)} download="{e.slug}.ics">Add to calendar<span class="visually-hidden">: {e.name}</span></a>{/if}
              {#if e.url && e.availability !== 'SoldOut'}<a class="button" href={e.url}>Tickets<span class="visually-hidden"> for {e.name}</span></a>{/if}
            </p>
          </div>
          {@html `<script type="application/ld+json">${jsonLdText(eventJsonLd(e, ctx.siteUrl))}</` + 'script>'}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">No public events are announced right now.</p>
  {/each}
  {#if dates.length}
    <h3 class="calendar-month">Dates already taken</h3>
    <ul class="availability" role="list">
      {#each dates as d (d.date)}
        <li class="availability-date availability-{d.status}" id="date-{d.date}">
          <time datetime={d.date}>{day(d.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</time>
          <span class="badge">{AVAILABILITY_LABEL[d.status]}</span>
          {#if d.label}<span class="muted">{d.label}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if f.cta_url && f.cta_label}<p><a class="button" href={f.cta_url}>{f.cta_label}</a></p>{/if}
</section>
