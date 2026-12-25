/**
 * Scheduling a page, a post or a collection item (spec 083, step 2): the calls of the Schedule card and of
 * Content → Scheduled, the arithmetic between a time on a clock somewhere and a moment, and the words.
 *
 * A schedule is kept as moments (UTC). People think in a place's clock time, so the dialog asks for a date, a
 * time and a time zone and shows what moment that is; the zone is kept with the schedule as the one its maker
 * thought in. No date library: `Intl` knows every zone's rules.
 */
import { CMSApiError } from '@/lib/cms-api';
import { ask, contentIdOf, type HistoryItem } from '@/lib/content-history';

export type ScheduleItem = HistoryItem;

export interface ScheduleFailure {
  /** `content_not_found`, `content_invalid`, `hook_refused`, `review_open`, `kept_failing` or `arrived_late` */
  reason: string;
  message: string;
  at: string;
  /** What could not be done: putting the item on the site, or taking it off */
  step?: 'publish' | 'unpublish';
  /** Languages that had gone on the site before the run stopped */
  published_locales?: string[];
}
export interface Schedule {
  id: string;
  /** `one_time` is what this screen makes; `recurring` and `embargo` can be made through the API */
  schedule_type: string;
  publish_at: string | null;
  unpublish_at: string | null;
  recurring_rule: unknown;
  window_start: string | null;
  window_end: string | null;
  timezone: string;
  /** `pending`, `active` (on the site, to be taken down), `inactive`, `completed`, `cancelled`, `failed` */
  status: string;
  next_execution_at: string | null;
  last_executed_at: string | null;
  execution_count: number;
  created_by: { type: string; name: string } | null;
  created_at: string;
  failure: ScheduleFailure | null;
  replaced?: boolean;
}
export interface ScheduledContent {
  status: 'draft' | 'published';
  slug?: string;
  page_type?: string;
  collection?: string;
  item?: number;
}
export interface ScheduleRow extends Pick<Schedule, 'id' | 'schedule_type' | 'publish_at' | 'unpublish_at' | 'window_start' | 'window_end' | 'timezone' | 'status' | 'next_execution_at' | 'created_by' | 'created_at' | 'failure'> {
  /** When it last did something, and when the row last changed (for a cancelled one: when it was cancelled) */
  last_executed_at?: string | null;
  updated_at?: string;
  content_type: 'page' | 'post' | 'collection_item';
  content_id: string;
  content_title: string;
  /** Null when the item is in the trash */
  content: ScheduledContent | null;
}
export interface SchedulePage {
  data: ScheduleRow[];
  meta: { count: number; current_page: number; total_pages: number };
}

export const PAGE_SIZE = 20;

/** What a list of content knows a scheduled item by: a page or post by its slug, a collection item by its number */
export function markKey(type: ScheduleRow['content_type'], content: Pick<ScheduledContent, 'slug' | 'page_type' | 'collection' | 'item'>): string {
  if (type === 'collection_item') return `${content.collection ?? ''}/${content.item ?? ''}`;
  return type === 'page' ? `${content.page_type || '*'}/${content.slug ?? ''}` : `${content.slug ?? ''}`;
}

/** Where an item's schedule is: found by its address once (schedules are kept by id) */
export async function schedulePath(item: ScheduleItem): Promise<string> {
  return `/api/cms/content/${item.type}/${encodeURIComponent(await contentIdOf(item))}/schedule/`;
}

export const scheduleApi = {
  /** The item's schedule in whatever state it is, or null when it never had one */
  async get(base: string): Promise<Schedule | null> {
    try {
      return (await ask<{ data: Schedule }>(base)).data;
    } catch (error) {
      if (error instanceof CMSApiError && error.status === 404) return null;
      throw error;
    }
  },
  /** Makes the schedule, or takes the place of the one there is. Moments, and the zone they were thought in */
  save: async (base: string, times: { publishAt: string | null; unpublishAt: string | null; zone: string }) =>
    (await ask<{ data: Schedule }>(base, { method: 'POST', body: JSON.stringify({ schedule_type: 'one_time', ...(times.publishAt && { publish_at: times.publishAt }), ...(times.unpublishAt && { unpublish_at: times.unpublishAt }), timezone: times.zone }) })).data,
  /** Cancels a schedule that waits; dismisses one that could not run */
  cancel: (base: string) => ask<{ status: string; message?: string }>(base, { method: 'DELETE' }),
  /** Where a schedule is when only its item's id is known (a row of the list) */
  pathOf: (type: string, id: string) => `/api/cms/content/${type}/${encodeURIComponent(id)}/schedule/`,
  /** What waits for the items of one kind, by where each item is: for the marks on a list of content. One request. */
  async marks(type: ScheduleRow['content_type']): Promise<Map<string, ScheduleRow>> {
    const found = await ask<SchedulePage>(`/api/cms/schedules/?page=1&page_size=100&status=upcoming&content_type=${type}`);
    return new Map(found.data.filter((row) => row.content).map((row) => [markKey(type, row.content!), row]));
  },
  /** The environment's schedules: what is still to come unless `status` says otherwise */
  list: ({ page = 1, status = 'upcoming', type }: { page?: number; status?: string; type?: string } = {}) =>
    ask<SchedulePage>(`/api/cms/schedules/?page=${page}&page_size=${PAGE_SIZE}${status ? `&status=${encodeURIComponent(status)}` : ''}${type ? `&content_type=${encodeURIComponent(type)}` : ''}`),
};

// ---------------------------------------------------------------------------------------------------------------
// A clock time somewhere, and a moment

const PARTS: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
const formats = new Map<string, Intl.DateTimeFormat | null>();
/** The formatter of a zone, or null when the zone is not one */
function formatOf(zone: string): Intl.DateTimeFormat | null {
  if (!formats.has(zone)) {
    let made: Intl.DateTimeFormat | null = null;
    try {
      // (Offsets such as "+01:00" are accepted by some engines; a zone here is a place, or UTC)
      made = zone === 'UTC' || /^[A-Za-z_]+\/[A-Za-z0-9_+\-/]+$/.test(zone) ? new Intl.DateTimeFormat('en-US', { ...PARTS, timeZone: zone }) : null;
    } catch {
      made = null;
    }
    formats.set(zone, made);
  }
  return formats.get(zone) ?? null;
}

/** What the clocks of a zone show at a moment, as if it were UTC (in milliseconds) */
function clockAt(instant: number, format: Intl.DateTimeFormat): number {
  const part: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(new Date(instant))) if (type !== 'literal') part[type] = Number(value);
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
}

const two = (n: number) => String(n).padStart(2, '0');

/** The date and the time the clocks of a zone show at a moment. A zone that is none is read as UTC. */
export function wallOf(iso: string, zone: string): { date: string; time: string } {
  const shown = new Date(clockAt(Date.parse(iso), formatOf(zone) ?? formatOf('UTC')!));
  return { date: `${shown.getUTCFullYear()}-${two(shown.getUTCMonth() + 1)}-${two(shown.getUTCDate())}`, time: `${two(shown.getUTCHours())}:${two(shown.getUTCMinutes())}` };
}

export type ClockNote = 'missing' | 'twice' | null;

/**
 * The moment at which the clocks of a zone show this date and time, or null when the date, the time or the zone
 * is none.
 *
 * Twice a year, where clocks change, a time is no single moment. `missing`: the clocks go forward and never show
 * it (01:30 on the night they jump from 01:00 to 02:00); the moment given is the one that time would have been,
 * an hour on by the clock. `twice`: the clocks go back and show it two times; the first is given.
 */
export function zonedToInstant(date: string, time: string, zone: string): { instant: Date; note: ClockNote } | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  const format = formatOf(zone);
  if (!d || !t || !format) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // (30 February is no date: `Date.UTC` would make it 2 March)
  if (new Date(wall).getUTCDate() !== Number(d[3]) || new Date(wall).getUTCMonth() !== Number(d[2]) - 1) return null;
  // How far the zone's clocks are from UTC a day before, then, and a day after: a change of the clocks is between
  const DAY = 86_400_000;
  const offsets = [...new Set([wall - DAY, wall, wall + DAY].map((at) => clockAt(at, format) - at))];
  const moments = [...new Set(offsets.map((offset) => wall - offset))].filter((at) => clockAt(at, format) === wall).sort((a, b) => a - b);
  if (moments.length === 1) return { instant: new Date(moments[0]!), note: null };
  if (moments.length > 1) return { instant: new Date(moments[0]!), note: 'twice' };
  // Never shown: read with the offset from before the change, which is the moment the clocks show an hour on
  return { instant: new Date(wall - (clockAt(wall - DAY, format) - (wall - DAY))), note: 'missing' };
}

let listed: string[] | null = null;
/** Every time zone the browser knows, UTC first. (One name for each: which one depends on the browser.) */
export function zones(): string[] {
  if (!listed) {
    let all: string[] = [];
    try {
      all = Intl.supportedValuesOf('timeZone');
    } catch {
      all = [];
    }
    listed = ['UTC', ...all.filter((zone) => zone !== 'UTC')];
  }
  return listed;
}

/** The zone of the person's own computer, or UTC when it cannot be told */
export function ownZone(): string {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return formatOf(zone) ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Cities that the time zone database still files under an older name: shown by the name people use now */
const CITY: Record<string, string> = {
  'Asia/Calcutta': 'Kolkata',
  'Europe/Kiev': 'Kyiv',
  'Asia/Saigon': 'Ho Chi Minh City',
  'Asia/Ho_Chi_Minh': 'Ho Chi Minh City',
  'Asia/Katmandu': 'Kathmandu',
  'America/Buenos_Aires': 'Buenos Aires',
  'Asia/Rangoon': 'Yangon',
  'America/Godthab': 'Nuuk',
  'Atlantic/Faeroe': 'Faroe',
  'Pacific/Truk': 'Chuuk',
  'Pacific/Ponape': 'Pohnpei',
  'Asia/Dacca': 'Dhaka',
  'Asia/Thimbu': 'Thimphu',
  'Asia/Ulan_Bator': 'Ulaanbaatar',
  'Asia/Macao': 'Macau',
};

/** How far a zone's clocks are from UTC at a moment: "GMT+1", "GMT+5:30", "GMT+0" */
export function offsetWords(zone: string, atIso: string): string {
  const format = formatOf(zone);
  if (!format) return '';
  const at = Date.parse(atIso);
  const minutes = Math.round((clockAt(at, format) - Math.floor(at / 1000) * 1000) / 60_000);
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `GMT${sign}${Math.floor(abs / 60)}${abs % 60 ? `:${two(abs % 60)}` : ''}`;
}

/** A zone as a person looks for it: "London (Europe), GMT+0". `atIso`: the day the offset is for */
export function zoneLabel(zone: string, atIso: string = new Date().toISOString()): string {
  if (zone === 'UTC') return 'UTC';
  const parts = zone.split('/');
  const city = CITY[zone] ?? parts.at(-1)!.replace(/_/g, ' ');
  const region = parts.length > 1 ? parts[0]!.replace(/_/g, ' ') : '';
  const offset = offsetWords(zone, atIso);
  return `${city}${region ? ` (${region})` : ''}${offset ? `, ${offset}` : ''}`;
}

/**
 * The zones to choose from, as the picker shows them: the person's own first, then UTC, then the rest by city.
 * `also`: a zone that must be among them whatever the browser lists (the one an existing schedule was made for).
 */
export function zoneChoices(atIso: string, also?: string | null): { own: string; rest: Array<{ zone: string; label: string }> } {
  const own = ownZone();
  const all = new Set(zones());
  if (also && formatOf(also)) all.add(also);
  all.add(own);
  const rest = [...all].filter((zone) => zone !== 'UTC' && zone !== own).map((zone) => ({ zone, label: zoneLabel(zone, atIso) })).sort((a, b) => a.label.localeCompare(b.label));
  return { own, rest };
}

/** A clock time as the time field shows it: "1:30 AM" */
export function clockWords(time: string): string {
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!t) return time;
  return new Date(Date.UTC(2000, 0, 1, Number(t[1]), Number(t[2]))).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

/** What a skipped or doubled time means, for the person who chose it */
export function zoneNote(note: ClockNote, time: string, zone: string, instantIso: string): string {
  if (note === 'missing') return `${clockWords(time)} does not exist on that day in ${zone}, because the clocks go forward. It will run at ${clockWords(wallOf(instantIso, zone).time)}.`;
  if (note === 'twice') return `${clockWords(time)} happens twice on that day in ${zone}, because the clocks go back. It will run at the first one.`;
  return '';
}

// ---------------------------------------------------------------------------------------------------------------
// What the dialog checks

export interface TimesInput {
  /** Only a time to take the item off the site (for an item that is on it): nothing is published */
  only?: boolean;
  date: string;
  time: string;
  zone: string;
  /** "Also take it down at a time" */
  takeDown: boolean;
  downDate: string;
  downTime: string;
}
export type TimesField = 'date' | 'time' | 'zone' | 'downDate' | 'downTime';
export interface TimesCheck {
  errors: Partial<Record<TimesField, string>>;
  /** Problems that are certain already, though not everything is filled in: a time that has passed. Shown at once. */
  certain: Partial<Record<TimesField, string>>;
  /** The moment it is published, as soon as that much is right (the sentence says it while the rest is filled in) */
  publishAt: string | null;
  unpublishAt: string | null;
  /** Everything is right: it can be sent */
  ok: boolean;
  note: ClockNote;
  downNote: ClockNote;
}

/** As the API: nothing further ahead than ten years, and a minute's grace for a time that has just passed */
const MAX_AHEAD_MS = 10 * 365 * 86_400_000;
const GRACE_MS = 60_000;
const PASSED = 'has passed. Choose one that is still to come';

/** What is wrong with what was filled in, field by field; and the moments, as far as they are right */
export function checkTimes(input: TimesInput, now: Date = new Date()): TimesCheck {
  const errors: TimesCheck['errors'] = {};
  const certain: TimesCheck['certain'] = {};
  const out = (more: Partial<TimesCheck> = {}): TimesCheck => ({ errors, certain, publishAt: null, unpublishAt: null, note: null, downNote: null, ...more, ok: Object.keys(errors).length === 0 && more.ok !== false });
  if (!formatOf(input.zone)) {
    errors.zone = 'Choose a time zone from the list.';
    return out({ ok: false });
  }
  const today = wallOf(now.toISOString(), input.zone).date;
  const tooFar = now.getTime() + MAX_AHEAD_MS;
  const wantsDown = input.only === true || input.takeDown;

  let up: ReturnType<typeof zonedToInstant> = null;
  if (!input.only) {
    if (!input.date) errors.date = 'Choose a date.';
    if (!input.time) errors.time = 'Choose a time.';
    if (input.date && input.time) {
      up = zonedToInstant(input.date, input.time, input.zone);
      if (!up) errors.date = 'That date does not exist.';
      else if (input.date < today) errors.date = certain.date = `That day ${PASSED}, or publish now.`;
      else if (up.instant.getTime() < now.getTime() - GRACE_MS) errors.time = certain.time = `That time ${PASSED}, or publish now.`;
      else if (up.instant.getTime() > tooFar) errors.date = certain.date = 'That is more than ten years ahead.';
    }
  }
  const upOk = !!up && !errors.date && !errors.time;

  let down: ReturnType<typeof zonedToInstant> = null;
  if (wantsDown) {
    if (!input.downDate) errors.downDate = 'Choose a date.';
    if (!input.downTime) errors.downTime = 'Choose a time.';
    if (input.downDate && input.downTime) {
      down = zonedToInstant(input.downDate, input.downTime, input.zone);
      if (!down) errors.downDate = 'That date does not exist.';
      else if (input.only && input.downDate < today) errors.downDate = certain.downDate = `That day ${PASSED}.`;
      else if (input.only && down.instant.getTime() < now.getTime() - GRACE_MS) errors.downTime = certain.downTime = `That time ${PASSED}.`;
      else if (upOk && input.downDate < input.date) errors.downDate = certain.downDate = 'This must be after the day it is published.';
      else if (upOk && down.instant.getTime() <= up!.instant.getTime()) errors.downTime = certain.downTime = 'This must be after the time it is published.';
      else if (down.instant.getTime() > tooFar) errors.downDate = certain.downDate = 'That is more than ten years ahead.';
    }
  }
  const downOk = !!down && !errors.downDate && !errors.downTime;
  return out({ publishAt: upOk ? up!.instant.toISOString() : null, unpublishAt: downOk ? down!.instant.toISOString() : null, note: upOk ? up!.note : null, downNote: downOk ? down!.note : null });
}

// ---------------------------------------------------------------------------------------------------------------
// Words

/** The zone, or UTC when it is none: nothing that formats a time may throw over a name it does not know */
export const zoneOr = (zone: string): string => (formatOf(zone) ? zone : 'UTC');

/** The day of a moment in a zone: "Dec 24, 2026" */
export const dayIn = (iso: string, zone: string): string => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: zoneOr(zone) });

/** A moment as the clocks of a zone show it: "Tuesday, January 5, 2027 at 9:00 AM" */
export function whenIn(iso: string, zone: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zoneOr(zone) });
}

/** The same with its zone beside it, as every scheduled time is shown: "… at 9:00 AM (Europe/London)" */
export const whenZone = (iso: string, zone: string): string => `${whenIn(iso, zone)} (${zoneOr(zone)})`;

/** A moment, short, for a mark: "Jan 6, 9:00 AM" */
export function shortWhenIn(iso: string, zone: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zoneOr(zone) });
}

/**
 * The same moment on the reader's own clock, when that is another zone than the schedule's: "That is Thursday
 * 6:54 PM your time." Nothing when the two zones show the same time.
 */
export function localNote(iso: string, zone: string, own: string = ownZone()): string {
  const there = wallOf(iso, zone);
  const here = wallOf(iso, own);
  if (there.date === here.date && there.time === here.time) return '';
  const at = new Date(iso);
  const day = at.toLocaleDateString(undefined, { weekday: 'long', timeZone: zoneOr(own) });
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: zoneOr(own) });
  // (The date too when it is not the same week: a weekday alone would mislead)
  const far = Math.abs(Date.parse(`${there.date}T00:00:00Z`) - Date.parse(`${here.date}T00:00:00Z`)) > 86_400_000;
  return `That is ${far ? at.toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: zoneOr(own) }) : day} ${time} your time.`;
}

let relative: Intl.RelativeTimeFormat | null = null;
/** How far off a moment is: "in 11 days", "in 5 hours", "in 1 hour 59 minutes", "in 20 minutes" */
export function fromNow(iso: string, now: Date = new Date()): string {
  const ms = Date.parse(iso) - now.getTime();
  if (ms <= 0) return 'any moment now';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'in less than a minute';
  relative ??= new Intl.RelativeTimeFormat(undefined, { numeric: 'always' });
  if (minutes < 60) return relative.format(minutes, 'minute');
  // Under two hours the minutes matter: "in 1 hour 59 minutes" is not "in 1 hour"
  if (minutes < 120) return `${relative.format(1, 'hour')}${minutes % 60 ? ` ${minutes % 60} minute${minutes % 60 === 1 ? '' : 's'}` : ''}`;
  if (minutes < 48 * 60) return relative.format(Math.floor(minutes / 60), 'hour');
  return relative.format(Math.floor(minutes / (24 * 60)), 'day');
}

/**
 * What a schedule will put on the site, in the same words wherever it is said: the dialog, the card, and the
 * reminder after publishing by hand. (Spec 083, question 2: a schedule does what Publish would do at that moment.
 * If that decision changes, this and `publishContent` in the API change together.)
 */
export function publishDoes(what: string, status: 'draft' | 'published'): string {
  return status === 'published'
    ? `Every change saved to this ${what} by then goes on the site, finished or not (the same as pressing “Publish changes” at that moment). Until then the site stays as it is now.`
    : `This ${what} is published with whatever has been saved by then, including changes made after today.`;
}
export function publishWords(what: string, status: 'draft' | 'published', when: string): string {
  const does = publishDoes(what, status);
  return `On ${when}, ${does.charAt(0).toLowerCase()}${does.slice(1)}`;
}

/** Exactly what a schedule will do, before it is made */
export function scheduleSentence(o: { what: string; status: 'draft' | 'published'; publishAt: string | null; unpublishAt: string | null; zone: string; environment: { name: string; type: string } | null; now?: Date }): string {
  const outside = o.environment !== null && o.environment.type !== 'DEVELOPMENT';
  const lead = (text: string) => (outside ? `In ${o.environment!.name}: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text);
  if (!o.publishAt) {
    if (!o.unpublishAt) return '';
    return lead(`On ${whenZone(o.unpublishAt, o.zone)}, ${fromNow(o.unpublishAt, o.now)}, this ${o.what} comes off the site. Until then it stays on the site, and changes you publish still go on it.`);
  }
  const down = o.unpublishAt ? ` It comes off the site on ${whenZone(o.unpublishAt, o.zone)}.` : '';
  return lead(`${publishWords(o.what, o.status, `${whenZone(o.publishAt, o.zone)}, ${fromNow(o.publishAt, o.now)}`)}${down}`);
}

/** What this screen makes and changes; the others are shown, and can be cancelled */
export const isOneTime = (schedule: Pick<Schedule, 'schedule_type'>): boolean => schedule.schedule_type === 'one_time';

export function kindWords(schedule: Pick<Schedule, 'schedule_type'>): string {
  return schedule.schedule_type === 'one_time' ? 'One time' : schedule.schedule_type === 'recurring' ? 'Recurring' : schedule.schedule_type === 'embargo' ? 'Embargo' : schedule.schedule_type;
}

/** The state of a schedule, in the words the History tab uses for the site */
export function stateWords(schedule: Pick<Schedule, 'status'>): string {
  switch (schedule.status) {
    case 'pending':
      return 'Scheduled';
    case 'active':
      return 'On the site, to be taken down';
    case 'inactive':
      return 'Waiting for its next window';
    case 'completed':
      return 'Done';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Could not run';
    default:
      return schedule.status;
  }
}

/** Whether a schedule still has something to do */
export const isWaiting = (schedule: Pick<Schedule, 'status'> | null | undefined): boolean => !!schedule && (schedule.status === 'pending' || schedule.status === 'active' || schedule.status === 'inactive');

/** The moment a waiting schedule acts next */
export function nextOf(schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'next_execution_at'>): string | null {
  if (!isWaiting(schedule)) return null;
  return (schedule.status === 'pending' ? schedule.publish_at : schedule.unpublish_at) ?? schedule.next_execution_at;
}

/** How long past its time a schedule may be before the screen says that something is wrong */
export const OVERDUE_MS = 3 * 60_000;
/** A schedule whose time came some minutes ago and that has not run: the job worker may not be running */
export function isOverdue(schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'next_execution_at'>, now: Date = new Date()): boolean {
  const next = nextOf(schedule);
  return !!next && Date.parse(next) < now.getTime() - OVERDUE_MS;
}
export function overdueWords(schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'next_execution_at' | 'timezone'>): string {
  const next = nextOf(schedule)!;
  const taking = schedule.status === 'active';
  return `This was due at ${whenZone(next, schedule.timezone)} and has not run yet. The job worker may not be running. Ask an Admin, or ${taking ? 'unpublish' : 'publish'} it now.`;
}

export function scheduleWords(schedule: Pick<Schedule, 'created_by'>): { by: string } {
  const who = schedule.created_by;
  return { by: !who ? '' : who.type === 'api_key' ? `API key ${who.name}` : who.name };
}

/** Why a run could not be done, and what to do about it */
export function failureWords(failure: ScheduleFailure, what: string): { why: string; next: string } {
  const again = 'then schedule it again or publish it.';
  const admin = `Ask an Admin to look at the audit log, ${again}`;
  // A take-down that failed: the item is still where it was
  if (failure.step === 'unpublish') {
    const because =
      failure.reason === 'hook_refused' ? ` A hook refused it. It said: ${failure.message}`
      : failure.reason === 'content_not_found' ? ` This ${what} was no longer there.`
      : failure.reason === 'kept_failing' ? ` ${failure.message}`
      : '';
    return { why: `It could not be taken off the site and is still on it.${because}`, next: failure.reason === 'hook_refused' ? 'Deal with what it says, then unpublish it or schedule the take-down again.' : 'Ask an Admin to look at the audit log, then unpublish it or schedule the take-down again.' };
  }
  const went = failure.published_locales?.length ? ` Before it stopped, ${failure.published_locales.length === 1 ? 'one language' : 'these languages'} went on the site: ${failure.published_locales.join(', ')}.` : '';
  const nothing = went ? 'so it was not finished' : 'so nothing was published';
  // (The API's message starts "Not published: …"; the sentence already says so)
  const detail = failure.message.replace(/^Not published:\s*/i, '');
  switch (failure.reason) {
    case 'content_invalid':
      return { why: `Something required was missing or not valid, ${nothing}: ${detail}${went}`, next: `Put it right in the Content tab, ${again}` };
    case 'hook_refused':
      return { why: `A publish hook refused it, ${nothing}. It said: ${detail}${went}`, next: `Deal with what it says, ${again}` };
    case 'review_open':
      return { why: `This ${what} was in review when its time came, ${nothing}.`, next: `Finish the review, ${again}` };
    case 'kept_failing':
      return { why: `The server could not do it, ${nothing}. ${detail}${went}`, next: admin };
    case 'arrived_late':
      return { why: 'This schedule arrived with a backup after its time, so it was not run.', next: 'Schedule it again or publish by hand.' };
    case 'content_not_found':
      return { why: `This ${what} was no longer there when its time came.`, next: 'Nothing was published. Schedule it again if it should be.' };
    default:
      return { why: `The schedule could not run, and nothing was published.${went}`, next: admin };
  }
}

/** Where the editor of a scheduled item is, or null when it cannot be opened (it is in the trash) */
export function editorHref(type: ScheduleRow['content_type'], content: ScheduledContent | null): string | null {
  if (!content) return null;
  if (type === 'page') return content.slug ? `/content/pages/${content.page_type || '*'}/${content.slug}` : null;
  if (type === 'post') return content.slug ? `/content/posts/${content.slug}` : null;
  return content.collection && content.item !== undefined ? `/content/collections/${content.collection}/${content.item}` : null;
}

export const TYPE_WORDS: Record<ScheduleRow['content_type'], string> = { page: 'Page', post: 'Post', collection_item: 'Collection item' };

/** What cancelling a schedule means, by what it was going to do */
export function cancelWords(schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'timezone'>, what: string, status: 'draft' | 'published'): string {
  const zone = schedule.timezone;
  const down = schedule.unpublish_at ? whenZone(schedule.unpublish_at, zone) : null;
  if (schedule.status === 'active' || !schedule.publish_at) return down ? `This ${what} will not be taken off the site on ${down}. It stays on the site. Nothing else changes.` : `The schedule of this ${what} stops. Nothing else changes.`;
  const up = whenZone(schedule.publish_at, zone);
  const first = status === 'published' ? `Changes saved to this ${what} will not go on the site on ${up}.` : `This ${what} will not be published on ${up}.`;
  return `${first}${down ? ` It will not be taken off the site on ${down} either.` : ''} Nothing else changes.`;
}

/** In a dialog that moves an item to the trash, when a schedule waits */
export function trashWords(schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'next_execution_at' | 'timezone'> | null | undefined): string {
  const next = schedule ? nextOf(schedule) : null;
  return next ? `Its schedule (${whenZone(next, schedule!.timezone)}) is cancelled and does not come back if you restore it.` : '';
}
