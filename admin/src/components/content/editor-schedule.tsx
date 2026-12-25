'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NO_SCHEDULING, ScheduleCard } from '@/components/content/schedule-card';
import { problemWords } from '@/lib/content-history';
import { isWaiting, nextOf, publishWords, scheduleApi, schedulePath, shortWhenIn, trashWords, whenZone, type Schedule, type ScheduleItem, type ScheduleRow } from '@/lib/content-schedule';
import { useOptionalTenant } from '@/lib/tenant-context';
import { canScheduleContent, useViewerAccess } from '@/lib/viewer-access';

/**
 * What an editor knows of its item's schedule, and how the parts of the screen that show it talk to each other:
 * the Schedule card (which reads and changes it), the mark and the "Schedule…" button beside Publish, and the
 * reminder after publishing by hand.
 */
export interface EditorScheduleState {
  schedule: Schedule | null;
  onChange: (schedule: Schedule | null) => void;
  /** Counts up to ask the card for its dialog */
  openSignal: number;
  askOpen: () => void;
  /** Counts up when the schedule was changed outside the card */
  refreshSignal: number;
  refresh: () => void;
  /** The item was just published or unpublished by hand while a schedule waits */
  reminded: boolean;
  remindIfWaiting: () => void;
  dismissReminder: () => void;
}

export function useEditorSchedule(): EditorScheduleState {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [openSignal, setOpen] = useState(0);
  const [refreshSignal, setRefresh] = useState(0);
  const [reminded, setReminded] = useState(false);
  const current = useRef<Schedule | null>(null);
  const onChange = useCallback((next: Schedule | null) => {
    current.current = next;
    setSchedule(next);
    // A reminder of a schedule that is no longer waiting has nothing to remind of
    if (!next || next.status !== 'pending') setReminded(false);
  }, []);
  return {
    schedule,
    onChange,
    openSignal,
    askOpen: useCallback(() => setOpen((n) => n + 1), []),
    refreshSignal,
    refresh: useCallback(() => setRefresh((n) => n + 1), []),
    reminded,
    remindIfWaiting: useCallback(() => { if (current.current?.status === 'pending') setReminded(true); }, []),
    dismissReminder: useCallback(() => setReminded(false), []),
  };
}

/** The Schedule card of a content editor (spec 083, step 2): who may schedule, and where, come from the editor */
export function EditorSchedule({ item, what, status, sched }: { item: ScheduleItem; what: string; status: 'draft' | 'published'; sched: EditorScheduleState }) {
  const access = useViewerAccess();
  const environment = useOptionalTenant()?.currentEnvironment ?? null;
  return (
    <ScheduleCard
      item={item}
      what={what}
      status={status}
      canSchedule={canScheduleContent(access)}
      environment={environment ? { name: environment.name, type: environment.type } : null}
      onChange={sched.onChange}
      openSignal={sched.openSignal}
      refreshSignal={sched.refreshSignal}
    />
  );
}

/** To the Schedule card, wherever on the page it is: into view, with the keyboard */
function toCard(event: { preventDefault: () => void }) {
  event.preventDefault();
  const card = document.getElementById('schedule-card');
  card?.scrollIntoView?.({ block: 'center' });
  card?.querySelector<HTMLElement>('[role="region"]')?.focus();
}

/**
 * Beside the editor's status: the item is scheduled, and for when. Words and an icon, not a colour alone; and a
 * way to the Schedule card, which may be further down (in the Content tab's side column).
 */
export function ScheduledMark({ schedule }: { schedule: Schedule | null }) {
  const at = schedule ? nextOf(schedule) : null;
  if (!schedule || !at) return null;
  const words = `${schedule.status === 'pending' ? 'Scheduled' : schedule.status === 'active' ? 'Comes off the site' : 'Scheduled'} · ${shortWhenIn(at, schedule.timezone)}`;
  return (
    <a
      href="#schedule-card" onClick={toCard} data-testid="scheduled-mark" title={`${whenZone(at, schedule.timezone)}. To the Schedule card.`}
      className="inline-flex min-h-11 items-center gap-1 rounded-md bg-blue-100 px-2 py-1 text-xs font-medium text-blue-900 underline-offset-2 hover:underline dark:bg-blue-950 dark:text-blue-100"
    >
      <CalendarClock className="h-3.5 w-3.5" aria-hidden />
      {words}
    </a>
  );
}

/** Beside Publish: the same dialog as the Schedule card's, for whoever does not look down the side column */
export function ScheduleButton({ sched, disabled }: { sched: EditorScheduleState; disabled?: boolean }) {
  const access = useViewerAccess();
  if (!canScheduleContent(access)) return null;
  // (A schedule that waits is changed or cancelled on its card: the mark beside this goes there)
  if (isWaiting(sched.schedule)) return null;
  return (
    <Button type="button" variant="outline" disabled={disabled} onClick={sched.askOpen} data-testid="schedule-button">
      <CalendarClock className="mr-2 h-4 w-4" aria-hidden />
      Schedule…
    </Button>
  );
}

/**
 * After publishing or unpublishing by hand while a schedule waits: the schedule is easily forgotten, and at its
 * time it publishes whatever is saved then. Said where the editor says such things, with the two things to do.
 */
export function StillScheduled({ item, what, status, sched }: { item: ScheduleItem; what: string; status: 'draft' | 'published'; sched: EditorScheduleState }) {
  const access = useViewerAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const box = useRef<HTMLDivElement>(null);
  const schedule = sched.schedule;
  const shown = sched.reminded && !!schedule && schedule.status === 'pending' && !!schedule.publish_at;
  useEffect(() => {
    // It appears because of something the person just did: it is said, not sprung on them
    if (shown) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [shown]);
  if (!shown) return <div role="status" aria-live="polite" className="sr-only" data-testid="still-scheduled" />;

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await scheduleApi.cancel(await schedulePath(item));
      sched.dismissReminder();
      sched.refresh();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={box} role="status" aria-live="polite" className="mb-4 space-y-3 rounded-md border border-blue-600/40 bg-blue-500/10 p-4 text-sm" data-testid="still-scheduled">
      <p className="flex items-start gap-2 font-medium"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> This {what} is still scheduled.</p>
      <p>{publishWords(what, status, whenZone(schedule.publish_at!, schedule.timezone))}</p>
      {error !== null && <p role="alert" className="text-destructive">{problemWords(error, 'The schedule could not be cancelled.', NO_SCHEDULING)}</p>}
      <div className="flex flex-wrap gap-2">
        {canScheduleContent(access) && <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => void cancel()}>Cancel schedule</Button>}
        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={sched.dismissReminder}>Keep it</Button>
      </div>
    </div>
  );
}

/** In a dialog that moves the item to the trash: what happens to its schedule, when one waits */
export function TrashScheduleNote({ schedule }: { schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'next_execution_at' | 'timezone'> | null | undefined }) {
  const words = trashWords(schedule);
  return words ? <p className="text-sm" data-testid="trash-schedule-note">{words}</p> : null;
}

/** What waits for the items of a list, read once for the whole list */
export function useScheduleMarks(type: ScheduleRow['content_type'], reloadKey: unknown = 0): Map<string, ScheduleRow> {
  const [marks, setMarks] = useState<Map<string, ScheduleRow>>(() => new Map());
  useEffect(() => {
    let on = true;
    // (A list is a list without its marks: a failure to read them is not shown)
    scheduleApi.marks(type).then((found) => on && setMarks(found), () => undefined);
    return () => { on = false; };
  }, [type, reloadKey]);
  return marks;
}

/** On a row of a list of content: it is scheduled, and for when */
export function ScheduledBadge({ row }: { row: ScheduleRow | undefined }) {
  const at = row ? nextOf(row) : null;
  if (!row || !at) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-1 text-xs font-medium text-blue-900 dark:bg-blue-950 dark:text-blue-100" data-testid="scheduled-badge" title={whenZone(at, row.timezone)}>
      <CalendarClock className="h-3.5 w-3.5" aria-hidden />
      {row.status === 'active' ? 'Comes off the site' : 'Scheduled'} · {shortWhenIn(at, row.timezone)}
    </span>
  );
}
