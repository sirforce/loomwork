# 014 - Content Scheduling

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 011-async-job-processing
- 013-version-history

## Overview

Enable time-based content publishing with support for:
- Future publish dates
- Automatic expiration/unpublish dates
- Recurring publish windows (seasonal, time-of-day)
- Time-zone aware scheduling

## Scheduling Types

### One-Time Schedule
Content goes live at a specific date/time and optionally expires.

### Recurring Window
Content is visible only during specified windows (e.g., weekdays 9-5, holiday seasons).

### Embargo
Content is hidden until a specific release date (common for press releases, product launches).

## Database Schema

```prisma
model ContentSchedule {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Content reference (polymorphic)
  contentType     ContentType
  contentId       String

  // Schedule type
  scheduleType    ScheduleType

  // One-time scheduling
  publishAt       DateTime?    // When to publish
  unpublishAt     DateTime?    // When to unpublish (optional)

  // Recurring window
  recurringRule   Json?        // RRULE-like specification
  windowStart     String?      // Time of day (HH:MM)
  windowEnd       String?      // Time of day (HH:MM)
  timezone        String       // IANA timezone (e.g., "America/New_York")

  // State
  status          ScheduleStatus @default(PENDING)
  lastExecutedAt  DateTime?
  nextExecutionAt DateTime?
  executionCount  Int          @default(0)

  // Metadata
  createdById     String
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  // Relations
  tenant          Tenant       @relation(fields: [tenantId], references: [id])
  environment     Environment  @relation(fields: [environmentId], references: [id])
  createdBy       User         @relation(fields: [createdById], references: [id])

  @@unique([contentType, contentId, environmentId])
  @@index([tenantId, environmentId])
  @@index([nextExecutionAt])
  @@index([status])
}

enum ScheduleType {
  ONE_TIME        // Single publish/unpublish
  RECURRING       // Repeating window
  EMBARGO         // Hidden until date
}

enum ScheduleStatus {
  PENDING         // Waiting for first execution
  ACTIVE          // Currently in publish window
  INACTIVE        // Outside publish window (recurring)
  COMPLETED       // One-time schedule finished
  CANCELLED       // Manually cancelled
}
```

### Recurring Rule Schema

```typescript
interface RecurringRule {
  // Frequency
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';

  // Days of week (for weekly)
  daysOfWeek?: number[];  // 0=Sunday, 1=Monday, etc.

  // Days of month (for monthly)
  daysOfMonth?: number[]; // 1-31

  // Months (for yearly/seasonal)
  months?: number[];      // 1-12

  // Date range
  startDate: string;      // ISO date
  endDate?: string;       // ISO date (optional, null = forever)

  // Exceptions
  excludeDates?: string[]; // Specific dates to skip
}

// Example: Weekdays only, 9 AM - 5 PM Eastern
{
  "frequency": "weekly",
  "daysOfWeek": [1, 2, 3, 4, 5],
  "startDate": "2024-01-01",
  "endDate": null
}
// + windowStart: "09:00"
// + windowEnd: "17:00"
// + timezone: "America/New_York"

// Example: Holiday season (Nov 15 - Jan 5)
{
  "frequency": "yearly",
  "months": [11, 12, 1],
  "startDate": "2024-11-15",
  "endDate": "2025-01-05"
}
```

## API Endpoints

### Create/Update Schedule

```
POST /v2/content/{contentType}/{contentId}/schedule/
```

**Request Body (One-Time):**
```json
{
  "schedule_type": "one_time",
  "publish_at": "2024-02-01T09:00:00Z",
  "unpublish_at": "2024-02-28T23:59:59Z",
  "timezone": "America/New_York"
}
```

**Request Body (Recurring):**
```json
{
  "schedule_type": "recurring",
  "recurring_rule": {
    "frequency": "weekly",
    "days_of_week": [1, 2, 3, 4, 5],
    "start_date": "2024-01-01"
  },
  "window_start": "09:00",
  "window_end": "17:00",
  "timezone": "America/New_York"
}
```

**Request Body (Embargo):**
```json
{
  "schedule_type": "embargo",
  "publish_at": "2024-03-15T00:00:00Z",
  "timezone": "UTC"
}
```

**Response:** `202 Accepted`
```json
{
  "data": {
    "id": "sched_abc123",
    "schedule_type": "one_time",
    "publish_at": "2024-02-01T09:00:00Z",
    "unpublish_at": "2024-02-28T23:59:59Z",
    "timezone": "America/New_York",
    "status": "pending",
    "next_execution_at": "2024-02-01T14:00:00Z"
  }
}
```

### Get Schedule

```
GET /v2/content/{contentType}/{contentId}/schedule/
```

**Response:**
```json
{
  "data": {
    "id": "sched_abc123",
    "schedule_type": "recurring",
    "recurring_rule": {
      "frequency": "weekly",
      "days_of_week": [1, 2, 3, 4, 5],
      "start_date": "2024-01-01"
    },
    "window_start": "09:00",
    "window_end": "17:00",
    "timezone": "America/New_York",
    "status": "active",
    "next_execution_at": "2024-01-22T22:00:00Z",
    "last_executed_at": "2024-01-22T14:00:00Z",
    "execution_count": 15
  }
}
```

### Delete Schedule

```
DELETE /v2/content/{contentType}/{contentId}/schedule/
```

Removes schedule; content remains in current state.

**Response:** `202 Accepted`

### List Scheduled Content

```
GET /v2/schedules/
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| content_type | string | Filter by content type |
| status | string | Filter by schedule status |
| from | datetime | Schedules executing after this time |
| to | datetime | Schedules executing before this time |
| page | int | Page number |
| page_size | int | Items per page |

**Response:**
```json
{
  "data": [
    {
      "id": "sched_abc123",
      "content_type": "page",
      "content_id": "pg_homepage",
      "content_title": "Homepage - Holiday Version",
      "schedule_type": "one_time",
      "publish_at": "2024-12-01T00:00:00Z",
      "status": "pending"
    },
    {
      "id": "sched_def456",
      "content_type": "post",
      "content_id": "post_announcement",
      "content_title": "Product Launch Announcement",
      "schedule_type": "embargo",
      "publish_at": "2024-02-15T09:00:00Z",
      "status": "pending"
    }
  ],
  "meta": {
    "count": 12,
    "current_page": 1
  }
}
```

## Schedule Processing

### Worker Architecture

```typescript
// src/workers/schedule.worker.ts

import { Worker, Queue } from 'bullmq';
import { parseExpression } from 'cron-parser';

const scheduleQueue = new Queue('schedules', { connection: redis });

// Process schedules every minute
scheduleQueue.add(
  'process-schedules',
  {},
  {
    repeat: { cron: '* * * * *' },
  }
);

const worker = new Worker('schedules', async (job) => {
  if (job.name === 'process-schedules') {
    await processSchedules();
  }
}, { connection: redis });

async function processSchedules() {
  const now = new Date();

  // Find schedules that need action
  const schedules = await prisma.contentSchedule.findMany({
    where: {
      OR: [
        // One-time: publish time reached
        {
          scheduleType: 'ONE_TIME',
          status: 'PENDING',
          publishAt: { lte: now },
        },
        // One-time: unpublish time reached
        {
          scheduleType: 'ONE_TIME',
          status: 'ACTIVE',
          unpublishAt: { lte: now },
        },
        // Recurring: needs evaluation
        {
          scheduleType: 'RECURRING',
          status: { in: ['PENDING', 'ACTIVE', 'INACTIVE'] },
          nextExecutionAt: { lte: now },
        },
        // Embargo: release time reached
        {
          scheduleType: 'EMBARGO',
          status: 'PENDING',
          publishAt: { lte: now },
        },
      ],
    },
  });

  for (const schedule of schedules) {
    await processSchedule(schedule);
  }
}
```

### Schedule Evaluation

```typescript
async function processSchedule(schedule: ContentSchedule) {
  const now = new Date();

  switch (schedule.scheduleType) {
    case 'ONE_TIME':
      await processOneTimeSchedule(schedule, now);
      break;
    case 'RECURRING':
      await processRecurringSchedule(schedule, now);
      break;
    case 'EMBARGO':
      await processEmbargoSchedule(schedule, now);
      break;
  }
}

async function processOneTimeSchedule(schedule: ContentSchedule, now: Date) {
  if (schedule.status === 'PENDING' && schedule.publishAt && schedule.publishAt <= now) {
    // Publish content
    await publishContent(schedule.contentType, schedule.contentId);

    // Update schedule status
    await prisma.contentSchedule.update({
      where: { id: schedule.id },
      data: {
        status: schedule.unpublishAt ? 'ACTIVE' : 'COMPLETED',
        lastExecutedAt: now,
        nextExecutionAt: schedule.unpublishAt,
        executionCount: { increment: 1 },
      },
    });
  } else if (schedule.status === 'ACTIVE' && schedule.unpublishAt && schedule.unpublishAt <= now) {
    // Unpublish content
    await unpublishContent(schedule.contentType, schedule.contentId);

    // Mark as completed
    await prisma.contentSchedule.update({
      where: { id: schedule.id },
      data: {
        status: 'COMPLETED',
        lastExecutedAt: now,
        nextExecutionAt: null,
        executionCount: { increment: 1 },
      },
    });
  }
}

async function processRecurringSchedule(schedule: ContentSchedule, now: Date) {
  const rule = schedule.recurringRule as RecurringRule;
  const tz = schedule.timezone;

  // Check if currently within window
  const isInWindow = isWithinRecurringWindow(now, schedule);

  if (isInWindow && schedule.status !== 'ACTIVE') {
    // Enter window: publish
    await publishContent(schedule.contentType, schedule.contentId);
    await prisma.contentSchedule.update({
      where: { id: schedule.id },
      data: {
        status: 'ACTIVE',
        lastExecutedAt: now,
        nextExecutionAt: calculateNextWindowEnd(now, schedule),
        executionCount: { increment: 1 },
      },
    });
  } else if (!isInWindow && schedule.status === 'ACTIVE') {
    // Exit window: unpublish
    await unpublishContent(schedule.contentType, schedule.contentId);
    await prisma.contentSchedule.update({
      where: { id: schedule.id },
      data: {
        status: 'INACTIVE',
        lastExecutedAt: now,
        nextExecutionAt: calculateNextWindowStart(now, schedule),
        executionCount: { increment: 1 },
      },
    });
  }
}

function isWithinRecurringWindow(now: Date, schedule: ContentSchedule): boolean {
  const rule = schedule.recurringRule as RecurringRule;
  const tz = schedule.timezone;

  // Convert to schedule's timezone
  const localTime = toZonedTime(now, tz);
  const dayOfWeek = localTime.getDay();
  const timeOfDay = format(localTime, 'HH:mm');

  // Check date range
  if (rule.startDate && localTime < parseISO(rule.startDate)) return false;
  if (rule.endDate && localTime > parseISO(rule.endDate)) return false;

  // Check excluded dates
  if (rule.excludeDates?.includes(format(localTime, 'yyyy-MM-dd'))) return false;

  // Check day of week (for weekly)
  if (rule.daysOfWeek && !rule.daysOfWeek.includes(dayOfWeek)) return false;

  // Check day of month (for monthly)
  if (rule.daysOfMonth && !rule.daysOfMonth.includes(localTime.getDate())) return false;

  // Check months (for yearly/seasonal)
  if (rule.months && !rule.months.includes(localTime.getMonth() + 1)) return false;

  // Check time window
  if (schedule.windowStart && timeOfDay < schedule.windowStart) return false;
  if (schedule.windowEnd && timeOfDay >= schedule.windowEnd) return false;

  return true;
}
```

## Content Visibility

### Query Modification

When fetching content, include schedule awareness:

```typescript
async function getPublishedContent(contentType: string, contentId: string) {
  const content = await prisma.page.findFirst({
    where: {
      id: contentId,
      status: 'PUBLISHED',
    },
  });

  if (!content) return null;

  // Check if there's an active schedule
  const schedule = await prisma.contentSchedule.findUnique({
    where: {
      contentType_contentId_environmentId: {
        contentType: 'PAGE',
        contentId,
        environmentId: content.environmentId,
      },
    },
  });

  // If scheduled and not in active window, hide content
  if (schedule) {
    if (schedule.scheduleType === 'EMBARGO' && schedule.status === 'PENDING') {
      return null; // Still embargoed
    }
    if (schedule.scheduleType === 'RECURRING' && schedule.status === 'INACTIVE') {
      return null; // Outside recurring window
    }
    if (schedule.scheduleType === 'ONE_TIME' && schedule.status === 'COMPLETED' && schedule.unpublishAt) {
      return null; // Past unpublish date
    }
  }

  return content;
}
```

### Preview Override

With `preview=1`, scheduled content is visible regardless of schedule state.

## Admin UI Integration

### Schedule Panel

```
┌─────────────────────────────────────────────────────────────────┐
│ Page: Holiday Promo Banner                     [Schedule ▾]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Publishing Schedule                                             │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ (•) No schedule - publish/unpublish manually                   │
│ ( ) One-time schedule                                          │
│ ( ) Recurring window                                           │
│ ( ) Embargo until date                                         │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ ○ One-time schedule                                            │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Publish at:    [Dec 1, 2024 ▾] [12:00 AM ▾]                ││
│ │ Unpublish at:  [Jan 5, 2025 ▾] [11:59 PM ▾]  ☐ No end date ││
│ │ Timezone:      [America/New_York ▾]                         ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ ○ Recurring window                                             │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Repeat:        [Weekly ▾]                                   ││
│ │ Days:          ☑ Mon ☑ Tue ☑ Wed ☑ Thu ☑ Fri ☐ Sat ☐ Sun   ││
│ │ Time window:   [09:00 AM ▾] to [05:00 PM ▾]                 ││
│ │ Timezone:      [America/New_York ▾]                         ││
│ │ Start date:    [Jan 1, 2024 ▾]                              ││
│ │ End date:      [Dec 31, 2024 ▾]  ☐ No end date              ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│                                    [Cancel] [Save Schedule]    │
└─────────────────────────────────────────────────────────────────┘
```

### Content Calendar View

```
┌─────────────────────────────────────────────────────────────────┐
│ Content Calendar                    January 2024   [< Month >] │
├─────────────────────────────────────────────────────────────────┤
│ Sun     Mon     Tue     Wed     Thu     Fri     Sat            │
├─────────────────────────────────────────────────────────────────┤
│         1       2       3       4       5       6              │
│         ┌───┐                                                   │
│         │📄 │ New Year Post                                    │
│         └───┘ publishes 9am                                    │
│                                                                 │
│ 7       8       9       10      11      12      13             │
│                         ┌────────────────────────┐             │
│                         │ 🎯 Product Launch      │             │
│                         │    embargo lifts       │             │
│                         └────────────────────────┘             │
│                                                                 │
│ 14      15      16      17      18      19      20             │
│ ┌──────────────────────────────────────────────────┐           │
│ │ 📅 Weekly Promo (Mon-Fri 9am-5pm)               │           │
│ └──────────────────────────────────────────────────┘           │
│                                                                 │
│ Legend: 📄 One-time  📅 Recurring  🎯 Embargo  ⏱️ Expiring     │
└─────────────────────────────────────────────────────────────────┘
```

### Scheduled Content List

```
┌─────────────────────────────────────────────────────────────────┐
│ Scheduled Content                              [+ New Schedule] │
├─────────────────────────────────────────────────────────────────┤
│ Filter: [All Types ▾] [All Status ▾] [This Week ▾]            │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 📄 Holiday Promo Banner                    Page             ││
│ │ Publishes: Dec 1, 2024 12:00 AM EST                        ││
│ │ Expires: Jan 5, 2025 11:59 PM EST                          ││
│ │ Status: ⏳ Pending                                          ││
│ │                                          [Edit] [Cancel]    ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🎯 Q1 Earnings Announcement               Post              ││
│ │ Embargo lifts: Feb 15, 2024 9:00 AM EST                    ││
│ │ Status: ⏳ Pending                                          ││
│ │                                          [Edit] [Cancel]    ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 📅 Business Hours Banner                   Page             ││
│ │ Window: Mon-Fri 9:00 AM - 5:00 PM EST                      ││
│ │ Status: ✅ Active (next: exits today 5:00 PM)              ││
│ │                                          [Edit] [Cancel]    ││
│ └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

## Integration with Other Specs

### 013-version-history
- Scheduled publish/unpublish creates version with appropriate status
- Version history shows "Published via schedule" attribution

### 015-content-workflow
- Schedule can only be set on content in "Approved" workflow state
- Workflow transitions can reset/cancel schedules

### 016-preview-urls
- Preview URLs bypass schedule restrictions
- Shows "Scheduled for [date]" indicator in preview

### 008-webhooks
- `content.scheduled` - When schedule is created
- `content.schedule_executed` - When schedule triggers publish/unpublish
- `content.schedule_cancelled` - When schedule is removed

## Permissions

| Action | Owner | Admin | Editor | Viewer |
|--------|-------|-------|--------|--------|
| View schedules | ✓ | ✓ | ✓ | ✓ |
| Create schedule | ✓ | ✓ | ✓ | ✗ |
| Edit schedule | ✓ | ✓ | ✓ | ✗ |
| Cancel schedule | ✓ | ✓ | ✓ | ✗ |
| View calendar | ✓ | ✓ | ✓ | ✓ |

## Deliverables

1. ContentSchedule database model and migrations
2. Schedule CRUD API endpoints
3. List scheduled content endpoint
4. Schedule processing worker
5. Recurring window evaluation logic
6. Content visibility filtering
7. Schedule panel in content editor
8. Content calendar view
9. Scheduled content list view
10. Webhook events for schedule actions
11. Test suite

## Acceptance Criteria

- [ ] One-time schedules publish at specified time
- [ ] One-time schedules unpublish at expiration
- [ ] Recurring windows publish/unpublish on schedule
- [ ] Time zones correctly observed
- [ ] Calendar shows all scheduled content
- [ ] Preview bypasses schedule restrictions
- [ ] Schedules create appropriate versions
- [ ] Webhook fired on schedule execution
- [ ] Workers process schedules within 1 minute
- [ ] Cancelled schedules stop future executions
- [ ] Embargo content hidden until release
