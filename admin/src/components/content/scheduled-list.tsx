'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CancelDialog } from '@/components/content/schedule-card';
import { problemWords } from '@/lib/content-history';
import { TYPE_WORDS, editorHref, failureWords, fromNow, isOneTime, isOverdue, isWaiting, kindWords, localNote, nextOf, overdueWords, scheduleApi, scheduleWords, stateWords, whenZone, type ScheduleRow } from '@/lib/content-schedule';

const FIELD = 'h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
const STATES = [['upcoming', 'Upcoming'], ['failed', 'Could not run'], ['completed', 'Done'], ['cancelled', 'Cancelled']] as const;
/** What the list is, for whoever hears it rather than sees the filter */
const LIST_NAME: Record<string, string> = { upcoming: 'Upcoming schedules, soonest first', failed: 'Schedules that could not run', completed: 'Schedules that are done', cancelled: 'Cancelled schedules' };
const KINDS = [['', 'Everything'], ['page', 'Pages'], ['post', 'Posts'], ['collection_item', 'Collection items']] as const;
const WHAT = { page: 'page', post: 'post', collection_item: 'item' } as const;
const PAGE = 20;

/** Everything that is scheduled in the environment (spec 083, step 2): soonest first, with a way to each item */
export function ScheduledList({ canSchedule = false }: { /** Editors and above: a waiting schedule can be cancelled from its row */ canSchedule?: boolean }) {
  const [state, setState] = useState<string>('upcoming');
  const [kind, setKind] = useState('');
  const [rows, setRows] = useState<ScheduleRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  /** How many schedules could not run: said above the list, whatever it shows */
  const [failed, setFailed] = useState(0);
  const [cancelling, setCancelling] = useState<ScheduleRow | null>(null);
  const [said, setSaid] = useState('');
  /** The button that opened the confirmation: the keyboard goes back to it, or to the list when its row is gone */
  const opener = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(timer); }, []);
  const alive = useRef(true);
  /** Answers to a question that is no longer the one on the screen are dropped */
  const asked = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (page: number) => {
    const mine = page === 1 ? ++asked.current : asked.current;
    const res = await scheduleApi.list({ page, status: state, ...(kind && { type: kind }) });
    if (!alive.current || mine !== asked.current) return;
    setRows((had) => (page === 1 ? res.data : [...(had ?? []), ...res.data.filter((r) => !(had ?? []).some((h) => h.id === r.id))]));
    setTotal(res.meta.count);
    setMore(res.meta.current_page < res.meta.total_pages ? res.meta.current_page + 1 : null);
  }, [state, kind]);
  const first = useCallback(() => {
    setError(null);
    return load(1).catch((e: unknown) => { if (alive.current) { setRows(null); setError(e); } });
  }, [load]);
  useEffect(() => {
    // (Asks the API; what it sets, it sets when the answer is there)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void first();
  }, [first]);
  useEffect(() => {
    scheduleApi.list({ page: 1, status: 'failed' }).then((res) => alive.current && setFailed(res.meta.count), () => undefined);
  }, []);

  const filters = (
    <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
      <div className="space-y-1">
        <label htmlFor="scheduled-kind" className="block text-sm font-medium">Kind of content</label>
        <select id="scheduled-kind" className={FIELD} value={kind} onChange={(e) => { setRows(null); setKind(e.target.value); }}>
          {KINDS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="scheduled-state" className="block text-sm font-medium">Show</label>
        <select id="scheduled-state" className={FIELD} value={state} onChange={(e) => { setRows(null); setState(e.target.value); }}>
          {STATES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </div>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="scheduled-list">
      {filters}
      {failed > 0 && state !== 'failed' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border-l-4 border-destructive bg-destructive/5 p-3 text-sm" data-testid="scheduled-failed-notice">
          <span>{failed === 1 ? '1 schedule could not run.' : `${failed} schedules could not run.`} Nothing was published by {failed === 1 ? 'it' : 'them'}.</span>
          <Button type="button" variant="outline" className="h-11" onClick={() => { setRows(null); setState('failed'); }}>{failed === 1 ? 'Show it' : 'Show them'}</Button>
        </div>
      )}
      {error !== null ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <p>{problemWords(error, 'The schedules could not be loaded.')}</p>
          <Button type="button" variant="outline" className="mt-2 h-11 text-foreground" onClick={() => void first()}>Try again</Button>
        </div>
      ) : rows === null ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the schedules…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="scheduled-empty">
          {state === 'upcoming' && !kind ? 'Nothing is scheduled. To schedule a page, a post or a collection item, open it and use “Schedule…”.' : 'Nothing matches these filters.'}
        </p>
      ) : (
        <>
          <ol ref={list} tabIndex={-1} className="space-y-2 focus:outline-none" aria-label={LIST_NAME[state] ?? 'Schedules'}>
            {rows.map((r) => {
              const href = editorHref(r.content_type, r.content);
              const zone = r.timezone;
              const by = scheduleWords(r).by;
              const next = nextOf(r);
              const mine = next ? localNote(next, zone) : '';
              return (
                <li key={r.id} className="min-w-0 space-y-1 rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {href ? <Link href={href} className="inline-flex min-h-11 items-center break-words font-medium underline underline-offset-2">{r.content_title}</Link> : <span className="inline-flex min-h-11 items-center break-words font-medium">{r.content_title} (in the trash)</span>}
                    <Badge variant={r.status === 'failed' ? 'outline' : 'secondary'}>{TYPE_WORDS[r.content_type]} · {stateWords(r)}</Badge>
                    {!isOneTime(r) && <Badge variant="outline">{kindWords(r)}, made through the API</Badge>}
                  </div>
                  {isOneTime(r) || r.schedule_type === 'embargo' ? (
                    <>
                      {r.publish_at && r.status !== 'active' && <p>{r.status === 'pending' ? 'Publishes on' : 'Was to publish on'} <time dateTime={r.publish_at}>{whenZone(r.publish_at, zone)}</time>{r.status === 'pending' && Date.parse(r.publish_at) > now.getTime() ? `, ${fromNow(r.publish_at, now)}` : ''}</p>}
                      {r.unpublish_at && <p>{isWaiting(r) ? 'Comes off the site on' : 'Was to come off the site on'} <time dateTime={r.unpublish_at}>{whenZone(r.unpublish_at, zone)}</time></p>}
                    </>
                  ) : (
                    next && <p>Next: <time dateTime={next}>{whenZone(next, zone)}</time></p>
                  )}
                  {mine && <p className="text-muted-foreground">{mine}</p>}
                  {isOverdue(r, now) && <p className="rounded-md border-l-4 border-amber-600 bg-amber-500/10 p-2" data-testid="scheduled-overdue">{overdueWords(r)}</p>}
                  {r.status === 'completed' && r.last_executed_at && <p>Ran on <time dateTime={r.last_executed_at}>{whenZone(r.last_executed_at, zone)}</time></p>}
                  {r.status === 'cancelled' && r.updated_at && <p>Cancelled on <time dateTime={r.updated_at}>{whenZone(r.updated_at, zone)}</time></p>}
                  {r.failure && (
                    <div className="space-y-1 rounded-md border-l-4 border-destructive bg-destructive/5 p-2">
                      <p>Tried on <time dateTime={r.failure.at}>{whenZone(r.failure.at, zone)}</time></p>
                      <p className="break-words">{failureWords(r.failure, WHAT[r.content_type]).why}</p>
                      <p className="break-words">{failureWords(r.failure, WHAT[r.content_type]).next}</p>
                    </div>
                  )}
                  <p className="break-words text-muted-foreground">
                    {r.content ? (r.content.status === 'published' ? 'On the site now' : 'Not on the site yet') : 'In the trash'}
                    {by ? ` · Scheduled by ${by}` : ''}
                  </p>
                  {canSchedule && isWaiting(r) && (
                    <div>
                      <Button type="button" variant="outline" className="h-11" aria-label={`Cancel the schedule of ${r.content_title}`} onClick={(e) => { opener.current = e.currentTarget; setCancelling(r); }}>Cancel schedule</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            {more !== null && (
              <Button
                type="button" variant="outline" className="h-11" aria-busy={loadingMore} disabled={loadingMore}
                onClick={() => { setLoadingMore(true); setMoreError(null); void load(more).catch((e: unknown) => alive.current && setMoreError(e)).finally(() => alive.current && setLoadingMore(false)); }}
              >
                {loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{loadingMore ? 'Loading more…' : 'Show more'}
              </Button>
            )}
            {/* (Said only when there is more than is shown, or was) */}
            {(more !== null || rows.length > PAGE) && <p role="status" className="text-sm text-muted-foreground" data-testid="scheduled-count">Showing {rows.length} of {total}</p>}
            {moreError !== null && <p role="alert" className="text-sm text-destructive">{problemWords(moreError, 'More schedules could not be loaded.')}</p>}
          </div>
        </>
      )}
      {/* Always there, so that what is put into it is announced */}
      <p role="status" aria-live="polite" className={said ? 'rounded-md border border-green-600/40 bg-green-600/10 p-2 text-sm' : 'sr-only'} data-testid="scheduled-said">{said}</p>
      {cancelling && (
        <CancelDialog
          base={scheduleApi.pathOf(cancelling.content_type, cancelling.content_id)} what={WHAT[cancelling.content_type]} status={cancelling.content?.status ?? 'draft'} schedule={cancelling}
          onClose={() => { setCancelling(null); const back = opener.current; setTimeout(() => back?.isConnected && back.focus(), 0); }}
          onDone={async () => {
            setSaid(`The schedule of ${cancelling.content_title} is cancelled. Nothing else changed.`);
            setCancelling(null);
            await first();
            // Its row is gone from what is upcoming: the keyboard goes to the list
            setTimeout(() => (opener.current?.isConnected ? opener.current : list.current)?.focus(), 0);
          }}
        />
      )}
    </div>
  );
}
