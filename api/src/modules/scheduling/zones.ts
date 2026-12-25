/**
 * What a schedule may say about time, checked wherever a schedule comes in: the routes, a restored backup, a
 * sync (spec 083). On its own, so that those can use it without the scheduler.
 */

/** A place name of the time zone database (`Europe/London`, `America/Argentina/Buenos_Aires`), or UTC */
const PLACE = /^[A-Za-z][A-Za-z_]*(\/[A-Za-z0-9][A-Za-z0-9_+-]*){1,2}$/;
const known = new Map<string, boolean>();

/**
 * A time zone by its name in the IANA database, under any name the database has for it: `Asia/Kolkata` and
 * `Asia/Calcutta`, `Europe/Kyiv` and `Europe/Kiev`. (`Intl.supportedValuesOf` lists one name per zone, and which
 * one depends on the runtime: it is not asked.) Not an offset (`+01:00`), not an abbreviation (`EST`).
 */
export function isValidTimeZone(timezone: unknown): timezone is string {
  if (typeof timezone !== 'string' || timezone.length === 0 || timezone.length > 64) return false;
  if (timezone !== 'UTC' && !PLACE.test(timezone)) return false;
  const seen = known.get(timezone);
  if (seen !== undefined) return seen;
  let valid = false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    valid = true;
  } catch {
    valid = false;
  }
  if (known.size < 2000) known.set(timezone, valid);
  return valid;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const numbers = (value: unknown, min: number, max: number, most: number): boolean =>
  value === undefined || value === null || (Array.isArray(value) && value.length <= most && value.every((n) => Number.isInteger(n) && n >= min && n <= max));

/** A recurring rule as it is stored (`startDate`, `daysOfWeek`, …): nothing in it can make a run throw */
export function isValidRecurringRule(rule: unknown): boolean {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return false;
  const r = rule as Record<string, unknown>;
  if (typeof r.startDate !== 'string' || !DAY.test(r.startDate)) return false;
  if (r.endDate !== undefined && r.endDate !== null && (typeof r.endDate !== 'string' || !DAY.test(r.endDate))) return false;
  if (r.excludeDates !== undefined && r.excludeDates !== null && !(Array.isArray(r.excludeDates) && r.excludeDates.length <= 366 && r.excludeDates.every((d) => typeof d === 'string' && DAY.test(d)))) return false;
  return numbers(r.daysOfWeek, 0, 6, 7) && numbers(r.daysOfMonth, 1, 31, 31) && numbers(r.months, 1, 12, 12);
}

/** `HH:MM`, or nothing */
export const isTimeOfDay = (value: unknown): value is string => typeof value === 'string' && TIME.test(value);

/** A window must end later in the day than it starts: one that runs past midnight never opens */
export const windowInOrder = (start: string | null | undefined, end: string | null | undefined): boolean => !start || !end || end > start;

/** How long past its time a schedule may be when it arrives with a backup and still runs by itself */
export const ARRIVED_LATE_MS = 5 * 60_000;
