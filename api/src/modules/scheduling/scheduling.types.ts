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
  status: string;
  next_execution_at: string | null;
}

export interface ScheduleListOptions {
  contentType?: ContentType | undefined;
  status?: ScheduleStatus | undefined;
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
