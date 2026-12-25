'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { problemWords } from '@/lib/content-history';
import {
  cancelWords,
  checkTimes,
  dayIn,
  failureWords,
  fromNow,
  isOneTime,
  isOverdue,
  isWaiting,
  localNote,
  nextOf,
  overdueWords,
  publishDoes,
  scheduleApi,
  schedulePath,
  scheduleSentence,
  scheduleWords,
  stateWords,
  wallOf,
  whenZone,
  zoneChoices,
  zoneLabel,
  zoneNote,
  type Schedule,
  type ScheduleItem,
  type TimesField,
  type TimesInput,
} from '@/lib/content-schedule';
import { cn } from '@/lib/utils';

interface Props {
  /** The item open in the editor */
  item: ScheduleItem;
  /** "page", "post", "item" */
  what: string;
  /** Whether the item is on the site now */
  status: 'draft' | 'published';
  /** Editors and above. The proxy and the API decide; this keeps a button that cannot work out of sight */
  canSchedule: boolean;
  /** Outside Development the sentence names the environment */
  environment: { name: string; type: string } | null;
  /** The schedule as it is now (null: none), for the editor's own "Scheduled" mark */
  onChange?: (schedule: Schedule | null) => void;
  /** Counts up when something outside the card asks for the dialog (the "Schedule…" button beside Publish) */
  openSignal?: number;
  /** Counts up when the schedule was changed from outside the card (cancelled from the reminder): read it again */
  refreshSignal?: number;
}

export const NO_SCHEDULING = 'You do not have permission to schedule here. Ask an Admin.';
const FIELD = 'h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
/** How often the card asks again soon after a schedule's time has come; after that it asks every two minutes */
const QUICK_CHECKS = 12;

/** A scheduled moment, in the zone the schedule was made for, with that zone beside it */
const When = ({ iso, zone }: { iso: string; zone: string }) => <time dateTime={iso}>{whenZone(iso, zone)}</time>;

/** The time now, counted on every minute: what says "in 3 minutes" keeps being true */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * The schedule of the item in the editor (spec 083, step 2): whether it is scheduled, for when and by whom; making,
 * changing and cancelling a one-time schedule; and what became of the last one.
 */
export function ScheduleCard({ item, what, status, canSchedule, environment, onChange, openSignal = 0, refreshSignal = 0 }: Props) {
  const [base, setBase] = useState<string | null>(null);
  /** `undefined`: not read yet. `null`: the item never had a schedule */
  const [schedule, setSchedule] = useState<Schedule | null | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  /** What was just done or has just happened, for the region that announces it */
  const [said, setSaid] = useState('');
  /** The button to give the keyboard back to, by what it does (the buttons of the card change with the schedule) */
  const focusNext = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const titleId = useId();
  const key = JSON.stringify(item);
  const changed = useRef(onChange);
  const last = useRef<Schedule | null | undefined>(undefined);
  const now = useMinute();
  useEffect(() => { changed.current = onChange; });
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /** `watching`: a look at whether a schedule has run meanwhile. What it finds is said; a look by itself is not. */
  const read = useCallback(async (watching = false) => {
    try {
      const at = base ?? (await schedulePath(JSON.parse(key) as ScheduleItem));
      if (!alive.current) return;
      if (!base) setBase(at);
      const found = await scheduleApi.get(at);
      if (!alive.current) return;
      const before = last.current;
      last.current = found;
      setSchedule(found);
      setError(null);
      changed.current?.(found);
      // The state changed by itself (its time came): said aloud. A confirmation of something else no longer holds.
      if (watching && before && found && before.status !== found.status) {
        if (found.status === 'failed') setSaid('The schedule could not run.');
        else if (isWaiting(before) && (found.status === 'completed' || found.status === 'active')) setSaid(`The schedule ran: this ${what} is ${before.status === 'active' ? 'off the site' : 'on the site'}.`);
        else setSaid('');
      }
    } catch (e) {
      if (alive.current && !watching) setError(e);
    }
  }, [base, key, what]);
  useEffect(() => {
    // (Asks the API; what it sets, it sets when the answer is there)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
    // (Once for the item, and again when something outside changed the schedule)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshSignal]);

  // When its time has come the card asks again, so that it says what happened without the page being reloaded:
  // a little after the moment (the worker looks every minute), a few times soon after, then every two minutes for
  // as long as the schedule has not run
  const due = schedule ? nextOf(schedule) : null;
  const [asks, setAsks] = useState(0);
  useEffect(() => {
    if (!due) return;
    const wait = Math.max(Date.parse(due) - Date.now(), 0) + (asks === 0 ? 5_000 : asks < QUICK_CHECKS ? 20_000 : 120_000);
    // (Timers cannot wait longer than about 24 days; a schedule further off is read when the page is next opened)
    if (wait > 2_000_000_000) return;
    const timer = setTimeout(() => { void read(true).then(() => alive.current && setAsks((n) => n + 1)); }, wait);
    return () => clearTimeout(timer);
  }, [due, asks, read]);

  // Asked for from outside the card: the "Schedule…" button beside Publish
  const opened = useRef(openSignal);
  useEffect(() => {
    if (openSignal === opened.current) return;
    opened.current = openSignal;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (canSchedule) setEditing(true);
  }, [openSignal, canSchedule]);

  // After a dialog has closed: the keyboard goes to the button that opened it, or to the one that stands there now
  useEffect(() => {
    if (editing || cancelling || !focusNext.current) return;
    const wanted = focusNext.current;
    const soon = setTimeout(() => {
      const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>('button[data-action]') ?? [])];
      (buttons.find((b) => b.dataset.action === wanted) ?? buttons[0])?.focus();
      focusNext.current = null;
    }, 0);
    return () => clearTimeout(soon);
  }, [editing, cancelling, schedule]);

  const waiting = isWaiting(schedule);
  const zone = schedule?.timezone ?? 'UTC';
  const action = (name: string, text: string, onClick: () => void, variant: 'default' | 'outline' = 'outline') => (
    <Button type="button" variant={variant} className="h-11" data-action={name} disabled={busy} onClick={() => { focusNext.current = name; onClick(); }}>{text}</Button>
  );
  async function dismiss() {
    if (!base) return;
    setBusy(true);
    try {
      await scheduleApi.cancel(base);
      focusNext.current = 'schedule';
      setSaid('Dismissed.');
      await read();
    } catch (e) {
      setError(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  let body;
  if (schedule === undefined) {
    body = error ? (
      <div role="alert" className="space-y-2 text-sm text-destructive">
        <p>{problemWords(error, 'The schedule could not be loaded.')}</p>
        <Button type="button" variant="outline" className="h-11 text-foreground" onClick={() => { setError(null); void read(); }}>Try again</Button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the schedule…</p>
    );
  } else if (schedule && waiting) {
    const next = nextOf(schedule);
    const oneTime = isOneTime(schedule);
    const mine = next ? localNote(next, zone) : '';
    body = (
      <div className="space-y-3 text-sm">
        <div><Badge variant="secondary"><CalendarClock className="mr-1 h-3.5 w-3.5" aria-hidden />{stateWords(schedule)}</Badge></div>
        {!oneTime ? (
          <>
            <p>{schedule.schedule_type === 'embargo' ? 'An embargo made through the API. It publishes at the time below and hides nothing until then. It cannot be changed here.' : `A ${schedule.schedule_type} schedule made through the API. It cannot be changed here.`}</p>
            {next && <p>{schedule.schedule_type === 'embargo' ? 'Publishes on' : 'Next:'} <When iso={next} zone={zone} /></p>}
          </>
        ) : (
          <>
            {schedule.status === 'pending' && schedule.publish_at && <p>Publishes on <When iso={schedule.publish_at} zone={zone} /></p>}
            {schedule.unpublish_at && <p>Comes off the site on <When iso={schedule.unpublish_at} zone={zone} /></p>}
          </>
        )}
        {next && <p className="text-muted-foreground">{Date.parse(next) > now.getTime() ? `${fromNow(next, now)}.` : ''}{mine ? ` ${mine}` : ''}</p>}
        {isOverdue(schedule, now) && (
          // Not by colour alone: an icon and the words
          <p role="status" className="flex gap-2 rounded-md border-l-4 border-amber-600 bg-amber-500/10 p-3" data-testid="schedule-overdue">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{overdueWords(schedule)}</span>
          </p>
        )}
        {oneTime && schedule.status === 'pending' && <p className="text-muted-foreground" data-testid="schedule-does">{publishDoes(what, status)}</p>}
        {oneTime && schedule.status === 'active' && <p className="text-muted-foreground">It stays on the site until then. To change the take-down time, cancel and schedule again.</p>}
        <p className="break-words text-muted-foreground">
          {scheduleWords(schedule).by ? `Scheduled by ${scheduleWords(schedule).by} on ` : 'Scheduled on '}
          <time dateTime={schedule.created_at}>{dayIn(schedule.created_at, zone)}</time>
        </p>
        {canSchedule ? (
          <div className="flex flex-wrap gap-2">
            {oneTime && schedule.status === 'pending' && action('change', 'Change…', () => setEditing(true))}
            {action('cancel', 'Cancel schedule', () => setCancelling(true))}
          </div>
        ) : (
          <p className="text-muted-foreground">Editors can change or cancel it.</p>
        )}
      </div>
    );
  } else {
    const failure = schedule?.status === 'failed' ? schedule.failure : null;
    const meant = failure ? (failure.step === 'unpublish' ? schedule!.unpublish_at : schedule!.publish_at) : null;
    body = (
      <div className="space-y-3 text-sm">
        {failure ? (
          // Not by colour alone: it says "Could not run", why, and what to do
          <div className="space-y-1 rounded-md border-l-4 border-destructive bg-destructive/5 p-3" data-testid="schedule-failed">
            <p className="font-medium">Could not run</p>
            {meant && <p>It was due on <When iso={meant} zone={zone} />.</p>}
            <p className="break-words">{failureWords(failure, what).why}</p>
            <p className="break-words">{failureWords(failure, what).next}</p>
            <p className="text-muted-foreground">It will not be tried again automatically.</p>
          </div>
        ) : (
          <>
            <p>Not scheduled.</p>
            {schedule?.status === 'completed' && schedule.last_executed_at && <p className="text-muted-foreground">The last schedule ran on <When iso={schedule.last_executed_at} zone={zone} />.</p>}
            {schedule?.status === 'cancelled' && <p className="text-muted-foreground">The last schedule was cancelled.</p>}
          </>
        )}
        {canSchedule ? (
          <div className="flex flex-wrap gap-2">
            {action('schedule', failure ? 'Schedule again…' : 'Schedule…', () => setEditing(true))}
            {/* (`dismiss` runs when the button is pressed, not while this is drawn) */}
            {/* eslint-disable-next-line react-hooks/refs */}
            {failure && action('dismiss', 'Dismiss', () => void dismiss())}
          </div>
        ) : (
          <p className="text-muted-foreground">Editors can schedule it.</p>
        )}
      </div>
    );
  }

  return (
    <Card id="schedule-card" className="scroll-mt-24">
      <CardHeader>
        <CardTitle id={titleId}>Schedule</CardTitle>
      </CardHeader>
      <CardContent>
        <div ref={box} role="region" aria-labelledby={titleId} tabIndex={-1} className="space-y-3 focus:outline-none">
          {body}
          {schedule !== undefined && error !== null && <p role="alert" className="text-sm text-destructive">{problemWords(error, 'The schedule could not be loaded.', NO_SCHEDULING)}</p>}
          {/* Always there, so that what is put into it is announced */}
          <p role="status" aria-live="polite" className={cn('text-sm', said ? 'rounded-md border border-green-600/40 bg-green-600/10 p-2' : 'sr-only')} data-testid="schedule-said">{said}</p>
        </div>
      </CardContent>
      {editing && base && (
        <ScheduleDialog
          base={base} what={what} status={status} environment={environment} existing={schedule && isOneTime(schedule) && schedule.status === 'pending' ? schedule : null}
          onClose={() => setEditing(false)}
          onDone={(made) => {
            last.current = made;
            setSchedule(made);
            setAsks(0);
            changed.current?.(made);
            setSaid(made.publish_at ? `Scheduled for ${whenZone(made.publish_at, made.timezone)}.` : `Scheduled to come off the site on ${whenZone(made.unpublish_at!, made.timezone)}.`);
            focusNext.current = made.publish_at ? 'change' : 'cancel';
            setEditing(false);
          }}
        />
      )}
      {cancelling && base && schedule && (
        <CancelDialog
          base={base} what={what} status={status} schedule={schedule}
          onClose={() => setCancelling(false)}
          onDone={async () => {
            setSaid('The schedule is cancelled. Nothing else changed.');
            focusNext.current = 'schedule';
            await read();
            if (alive.current) setCancelling(false);
          }}
        />
      )}
    </Card>
  );
}

const tomorrow = (zone: string): string => wallOf(new Date(Date.now() + 86_400_000).toISOString(), zone).date;

interface DialogProps {
  base: string;
  what: string;
  status: 'draft' | 'published';
  environment: { name: string; type: string } | null;
  /** The schedule being changed, or null for a new one */
  existing: Schedule | null;
  onClose: () => void;
  onDone: (schedule: Schedule) => void;
}

/** A date, a time and a time zone; exactly what will happen; and then the schedule */
export function ScheduleDialog({ base, what, status, environment, existing, onClose, onDone }: DialogProps) {
  const [input, setInput] = useState<TimesInput>(() => {
    const own = zoneChoices(new Date().toISOString()).own;
    const zone = existing?.timezone ?? own;
    const up = existing?.publish_at ? wallOf(existing.publish_at, zone) : { date: tomorrow(zone), time: '09:00' };
    const down = existing?.unpublish_at ? wallOf(existing.unpublish_at, zone) : null;
    return { only: false, date: up.date, time: up.time, zone, takeDown: !!down, downDate: down?.date ?? '', downTime: down?.time ?? '' };
  });
  /** What is merely not filled in yet is said once the person has asked to schedule; what is certain, at once */
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const id = useId();
  const checked = useMemo(() => checkTimes(input), [input]);
  const set = (patch: Partial<TimesInput>) => { setInput((had) => ({ ...had, ...patch })); setError(null); };
  const wrong = (field: TimesField) => checked.certain[field] ?? (asked ? checked.errors[field] : undefined);
  // The offsets shown beside the zones are those of the day chosen (they change with summer time)
  const day = checked.publishAt ?? checked.unpublishAt ?? new Date().toISOString();
  const choices = useMemo(() => zoneChoices(day, existing?.timezone ?? input.zone), [day, existing?.timezone, input.zone]);

  async function go() {
    setAsked(true);
    setError(null);
    const first = (['date', 'time', 'zone', 'downDate', 'downTime'] as const).find((field) => checked.errors[field]);
    if (first || !checked.ok) {
      // To the first thing that is wrong
      setTimeout(() => document.getElementById(`${id}-${first ?? 'date'}`)?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      onDone(await scheduleApi.save(base, { publishAt: checked.publishAt, unpublishAt: checked.unpublishAt, zone: input.zone }));
    } catch (e) {
      // (The button is there to try again)
      setError(e);
      setBusy(false);
    }
  }

  const control = (field: TimesField, label: string, type: 'date' | 'time', value: string, patch: (v: string) => Partial<TimesInput>) => (
    <div className="min-w-0 space-y-1">
      <label htmlFor={`${id}-${field}`} className="block text-sm font-medium">{label}</label>
      <input
        id={`${id}-${field}`} type={type} value={value} disabled={busy} className={FIELD}
        aria-invalid={wrong(field) ? true : undefined} aria-describedby={`${id}-${field}-problem`}
        onChange={(e) => set(patch(e.target.value))}
      />
      <p id={`${id}-${field}-problem`} className="text-sm text-destructive">{wrong(field) ?? ''}</p>
    </div>
  );
  const note = checked.publishAt ? zoneNote(checked.note, input.time, input.zone, checked.publishAt) : '';
  const downNote = checked.unpublishAt ? zoneNote(checked.downNote, input.downTime, input.zone, checked.unpublishAt) : '';
  const sentence = scheduleSentence({ what, status, publishAt: checked.publishAt, unpublishAt: checked.unpublishAt, zone: input.zone, environment });
  const mine = checked.publishAt ?? checked.unpublishAt;
  const downFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      {control('downDate', 'Take-down date', 'date', input.downDate, (v) => ({ downDate: v }))}
      {control('downTime', 'Take-down time', 'time', input.downTime, (v) => ({ downTime: v }))}
    </div>
  );
  const kind = (only: boolean, title: string, says: string) => (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary">
      <input type="radio" name={`${id}-kind`} className="mt-1 h-4 w-4" checked={(input.only === true) === only} disabled={busy} onChange={() => set({ only, ...(only && !input.downDate && { downDate: tomorrow(input.zone), downTime: '09:00' }) })} />
      <span><span className="font-medium">{title}</span><span className="block text-muted-foreground">{says}</span></span>
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{existing ? 'Change the schedule' : `Schedule this ${what}`}</DialogTitle>
          <DialogDescription>
            {existing ? 'This takes the place of the schedule there is now. ' : ''}Nothing on the site changes until the time you choose.
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          {status === 'published' && !existing && (
            <fieldset className="space-y-2">
              <legend className="mb-2 font-medium">What to schedule</legend>
              {kind(false, 'Publish what is saved by then', 'The changes saved to it go on the site at a time.')}
              {kind(true, 'Only take it off the site', 'It comes off the site at a time (unpublish). Nothing is published.')}
            </fieldset>
          )}
          {!input.only && (
            <fieldset className="space-y-3">
              <legend className="mb-2 font-medium">Publish on</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {control('date', 'Date', 'date', input.date, (v) => ({ date: v }))}
                {control('time', 'Time', 'time', input.time, (v) => ({ time: v }))}
              </div>
            </fieldset>
          )}
          {input.only && (
            <fieldset className="space-y-3">
              <legend className="mb-2 font-medium">Take it off the site on (unpublish)</legend>
              {downFields}
            </fieldset>
          )}
          <div className="min-w-0 space-y-1">
            <label htmlFor={`${id}-zone`} className="block text-sm font-medium">Time zone</label>
            <select id={`${id}-zone`} value={input.zone} disabled={busy} className={FIELD} aria-invalid={wrong('zone') ? true : undefined} aria-describedby={`${id}-zone-problem`} onChange={(e) => set({ zone: e.target.value })}>
              <optgroup label="Your time zone">
                <option value={choices.own}>{zoneLabel(choices.own, day)}</option>
              </optgroup>
              {choices.own !== 'UTC' && <option value="UTC">UTC</option>}
              <optgroup label="All time zones, by city">
                {choices.rest.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}
              </optgroup>
            </select>
            <p id={`${id}-zone-problem`} className="text-sm text-destructive">{wrong('zone') ?? ''}</p>
            <p className="text-muted-foreground">The times you choose are clock times in this zone.</p>
          </div>
          {!input.only && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              {/* The take-down starts on the day it is published: usually it is that day or soon after */}
              <input type="checkbox" className="h-4 w-4" checked={input.takeDown} disabled={busy} onChange={(e) => set({ takeDown: e.target.checked, ...(e.target.checked && !input.downDate && { downDate: input.date }) })} />
              <span>Also take it down at a time</span>
            </label>
          )}
          {!input.only && input.takeDown && (
            <fieldset className="space-y-3">
              <legend className="mb-2 font-medium">Take it off the site on (unpublish)</legend>
              {downFields}
            </fieldset>
          )}
          <div aria-live="polite" className="space-y-2">
            {note && <p data-testid="schedule-clock-note">{note}</p>}
            {downNote && <p data-testid="schedule-clock-note-down">{downNote}</p>}
            {sentence && <p className="rounded-md border p-3" data-testid="schedule-sentence">{sentence}</p>}
            {mine && localNote(mine, input.zone) && <p className="text-muted-foreground" data-testid="schedule-local">{localNote(mine, input.zone)}</p>}
          </div>
          <p className="text-muted-foreground">Who may read it does not change. If something required is missing at that time, nothing is published and the Schedule card says why.</p>
          {error !== null && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-destructive">{problemWords(error, 'The schedule could not be saved.', NO_SCHEDULING)}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" className="h-11" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{existing ? 'Change schedule' : 'Schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Cancelling asks first, and says what does and does not change */
export function CancelDialog({ base, what, status, schedule, onClose, onDone }: { base: string; what: string; status: 'draft' | 'published'; schedule: Pick<Schedule, 'status' | 'publish_at' | 'unpublish_at' | 'timezone'>; onClose: () => void; onDone: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await scheduleApi.cancel(base);
      await onDone();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Cancel the schedule?</DialogTitle>
          <DialogDescription>{cancelWords(schedule, what, status)}</DialogDescription>
        </DialogHeader>
        {error !== null && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{problemWords(error, 'The schedule could not be cancelled.', NO_SCHEDULING)}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>Keep the schedule</Button>
          <Button type="button" variant="destructive" className="h-11" disabled={busy} onClick={() => void go()}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}Cancel schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
