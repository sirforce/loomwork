import { ContentType, ScheduleType, ScheduleStatus } from '@prisma/client';

export interface RecurringRule {
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  daysOfWeek?: number[] | undefined; // 0=Sunday, 1=Monday, etc.
  daysOfMonth?: number[] | undefined; // 1-31
  months?: number[] | undefined; // 1-12
  startDate: string; // ISO date
  endDate?: string | null | undefined; // ISO date (optional)
  excludeDates?: string[] | undefined; // Specific dates to skip
}

export interface CreateScheduleInput {
  schedule_type: 'one_time' | 'recurring' | 'embargo';
  publish_at?: string | undefined;
  unpublish_at?: string | undefined;
  recurring_rule?: {
    frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
    days_of_week?: number[] | undefined;
    days_of_month?: number[] | undefined;
    months?: number[] | undefined;
    start_date: string;
    end_date?: string | null | undefined;
    exclude_dates?: string[] | undefined;
  } | undefined;
  window_start?: string | undefined;
  window_end?: string | undefined;
  timezone?: string | undefined;
}

export interface ScheduleResponse {
  id: string;
  schedule_type: string;
  publish_at: string | null;
  unpublish_at: string | null;
  recurring_rule: RecurringRule | null;
  window_start: string | null;
  window_end: string | null;
  timezone: string;
  status: string;
  next_execution_at: string | null;
  last_executed_at: string | null;
  execution_count: number;
  /** Who made, or last replaced, the schedule. Null for schedules from before spec 083 */
  created_by: { type: string; name: string } | null;
  /** When it was made or last replaced */
  created_at: string;
  /** Why its run could not be done, when `status` is `failed`: names of fields and hooks, never content */
  failure: ScheduleFailure | null;
  /** In the answer to a POST: there was a schedule waiting, and this took its place */
  replaced?: boolean;
}

export interface ScheduleFailure {
  /** `content_not_found`, `content_invalid`, `hook_refused`, `review_open`, `kept_failing` or `arrived_late` */
  reason: string;
  message: string;
  at: string;
  /** What could not be done: putting the item on the site, or taking it off */
  step?: 'publish' | 'unpublish';
  /** The languages that had gone on the site before the run stopped, when any had */
  published_locales?: string[];
}

/** Where a scheduled item is, to link to it; never its text */
export interface ScheduledContent {
  status: 'draft' | 'published';
  slug?: string;
  page_type?: string;
  collection?: string;
  item?: number;
}

export interface ScheduleListItem {
  id: string;
  content_type: string;
  content_id: string;
  content_title: string;
  schedule_type: string;
  publish_at: string | null;
  unpublish_at: string | null;
  window_start: string | null;
  window_end: string | null;
  timezone: string;
  status: string;
  next_execution_at: string | null;
  /** When it last did something, and when it last changed (a cancelled one: when it was cancelled) */
  last_executed_at: string | null;
  updated_at: string;
  /** Null when the item is gone */
  content: ScheduledContent | null;
  created_by: { type: string; name: string } | null;
  created_at: string;
  failure: ScheduleFailure | null;
}

export interface ScheduleListOptions {
  contentType?: ContentType | undefined;
  status?: ScheduleStatus | undefined;
  /** Everything that still has something to do: waiting to publish, or published and waiting to be taken down */
  upcoming?: boolean | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface ScheduleListResponse {
  data: ScheduleListItem[];
  meta: {
    count: number;
    current_page: number;
    total_pages: number;
  };
}

export function toSnakeCase(scheduleType: ScheduleType): string {
  return scheduleType.toLowerCase();
}

export function toScheduleType(value: string): ScheduleType {
  switch (value.toLowerCase()) {
    case 'one_time':
      return 'ONE_TIME';
    case 'recurring':
      return 'RECURRING';
    case 'embargo':
      return 'EMBARGO';
    default:
      throw new Error(`Invalid schedule type: ${value}`);
  }
}

export function toContentType(value: string): ContentType {
  switch (value.toLowerCase()) {
    case 'page':
      return 'PAGE';
    case 'post':
      return 'POST';
    case 'collection_item':
      return 'COLLECTION_ITEM';
    default:
      throw new Error(`Invalid content type: ${value}`);
  }
}

export function fromContentType(value: ContentType): string {
  return value.toLowerCase();
}
