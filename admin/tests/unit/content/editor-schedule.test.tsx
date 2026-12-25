import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ScheduleButton, ScheduledBadge, ScheduledMark, StillScheduled, TrashScheduleNote, useEditorSchedule } from '@/components/content/editor-schedule';
import { ReadOnly } from '@/components/content/read-only';
import type { Schedule } from '@/lib/content-schedule';
import { ViewerAccessProvider, canScheduleContent } from '@/lib/viewer-access';

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 's1', schedule_type: 'one_time', publish_at: '2031-01-06T09:00:00.000Z', unpublish_at: null, recurring_rule: null, window_start: null, window_end: null, timezone: 'Europe/London', status: 'pending',
  next_execution_at: '2031-01-06T09:00:00.000Z', last_executed_at: null, execution_count: 0, created_by: null, created_at: '2026-12-24T10:00:00.000Z', failure: null, ...over,
});

describe('the mark beside an editor\'s status', () => {
  afterEach(cleanup);
  it('says in words that the item is scheduled and for when, and is a way to the Schedule card; nothing when it is not', () => {
    const { rerender } = render(<ScheduledMark schedule={schedule()} />);
    const mark = screen.getByTestId('scheduled-mark');
    expect(mark.textContent).toBe('Scheduled · Jan 6, 9:00 AM');
    expect(mark.getAttribute('title')).toBe('Monday, January 6, 2031 at 9:00 AM (Europe/London). To the Schedule card.');
    expect(mark.tagName).toBe('A');
    expect(mark.getAttribute('href')).toBe('#schedule-card');
    expect(mark.className).toMatch(/\bmin-h-11\b/);
    rerender(<ScheduledMark schedule={schedule({ status: 'active', unpublish_at: '2031-02-03T18:00:00.000Z' })} />);
    expect(screen.getByTestId('scheduled-mark').textContent).toBe('Comes off the site · Feb 3, 6:00 PM');
    for (const status of ['completed', 'cancelled', 'failed']) {
      rerender(<ScheduledMark schedule={schedule({ status })} />);
      expect(screen.queryByTestId('scheduled-mark')).toBeNull();
    }
    rerender(<ScheduledMark schedule={null} />);
    expect(screen.queryByTestId('scheduled-mark')).toBeNull();
  });

  it('takes the keyboard to the card', () => {
    render(<div><ScheduledMark schedule={schedule()} /><div id="schedule-card"><div role="region" tabIndex={-1}>card</div></div></div>);
    fireEvent.click(screen.getByTestId('scheduled-mark'));
    expect(document.activeElement).toBe(screen.getByRole('region'));
  });
});

describe('the pieces around the card', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  function Harness({ status = 'published' as 'draft' | 'published', first = schedule() as Schedule | null, viewer = false }) {
    const sched = useEditorSchedule();
    return (
      <ViewerAccessProvider value={{ role: viewer ? 'VIEWER' : 'EDITOR' }}>
        <button onClick={() => sched.onChange(first)}>load</button>
        <button onClick={sched.remindIfWaiting}>published by hand</button>
        <span data-testid="signals">{sched.openSignal}/{sched.refreshSignal}</span>
        <ScheduleButton sched={sched} />
        <StillScheduled item={{ type: 'page', pageType: 'tour', slug: 'fjord' }} what="page" status={status} sched={sched} />
      </ViewerAccessProvider>
    );
  }

  it('"Schedule…" beside Publish asks the card for its dialog; it is not there for a Viewer, nor while a schedule waits', () => {
    render(<Harness first={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Schedule…' }));
    expect(screen.getByTestId('signals').textContent).toBe('1/0');
    fireEvent.click(screen.getByRole('button', { name: 'load' }));
    cleanup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'load' }));
    expect(screen.queryByRole('button', { name: 'Schedule…' })).toBeNull();
    cleanup();
    render(<Harness first={null} viewer />);
    expect(screen.queryByRole('button', { name: 'Schedule…' })).toBeNull();
  });

  it('after publishing by hand while a schedule waits: says that it is still scheduled, and what that will do', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
      return url.pathname.endsWith('/content-items/') ? Response.json({ data: [{ id: 'pg1' }] }) : Response.json({ status: 'accepted' }, { status: 202 });
    }));
    render(<Harness />);
    // The region is there, and empty, before there is anything to say
    expect(screen.getByTestId('still-scheduled').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'published by hand' }));
    expect(screen.getByTestId('still-scheduled').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'load' }));
    fireEvent.click(screen.getByRole('button', { name: 'published by hand' }));
    const notice = screen.getByTestId('still-scheduled');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toMatch(/This page is still scheduled\./);
    expect(notice.textContent).toMatch(/On Monday, January 6, 2031 at 9:00 AM \(Europe\/London\), every change saved to this page by then goes on the site, finished or not \(the same as pressing “Publish changes” at that moment\)\. Until then the site stays as it is now\./);
    // Keep it: the reminder goes, the schedule stays
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByTestId('still-scheduled').textContent).toBe('');
    expect(calls.some((c) => c.startsWith('DELETE'))).toBe(false);
    // Cancel schedule: cancelled, and the card is told to read again
    fireEvent.click(screen.getByRole('button', { name: 'published by hand' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel schedule' }));
    await waitFor(() => expect(calls).toContain('DELETE /api/cms/content/page/pg1/schedule/'));
    await waitFor(() => expect(screen.getByTestId('signals').textContent).toBe('0/1'));
    expect(screen.getByTestId('still-scheduled').textContent).toBe('');
  });

  it('a draft that was unpublished by hand is reminded in the words for a draft; a Viewer is told and cannot cancel', () => {
    render(<Harness status="draft" viewer />);
    fireEvent.click(screen.getByRole('button', { name: 'load' }));
    fireEvent.click(screen.getByRole('button', { name: 'published by hand' }));
    expect(screen.getByTestId('still-scheduled').textContent).toMatch(/this page is published with whatever has been saved by then, including changes made after today\./);
    expect(screen.queryByRole('button', { name: 'Cancel schedule' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeTruthy();
  });

  it('a dialog that moves an item to the trash says what happens to its schedule, when one waits', () => {
    const { rerender } = render(<TrashScheduleNote schedule={schedule()} />);
    expect(screen.getByTestId('trash-schedule-note').textContent).toBe('Its schedule (Monday, January 6, 2031 at 9:00 AM (Europe/London)) is cancelled and does not come back if you restore it.');
    rerender(<TrashScheduleNote schedule={schedule({ status: 'completed' })} />);
    expect(screen.queryByTestId('trash-schedule-note')).toBeNull();
  });

  it('a row of a list of content says that its item is scheduled, and for when', () => {
    const row = { ...schedule(), content_type: 'page', content_id: 'p1', content_title: 'Fjord', content: { status: 'draft', slug: 'fjord', page_type: 'tour' } } as never;
    const { rerender } = render(<ScheduledBadge row={row} />);
    expect(screen.getByTestId('scheduled-badge').textContent).toBe('Scheduled · Jan 6, 9:00 AM');
    expect(screen.getByTestId('scheduled-badge').getAttribute('title')).toBe('Monday, January 6, 2031 at 9:00 AM (Europe/London)');
    rerender(<ScheduledBadge row={undefined} />);
    expect(screen.queryByTestId('scheduled-badge')).toBeNull();
  });
});

describe('who is offered scheduling (canScheduleContent)', () => {
  it('Editors and above, super admins, never a Viewer or the demo visitor', () => {
    expect(['OWNER', 'ADMIN', 'EDITOR'].map((role) => canScheduleContent({ role }))).toEqual([true, true, true]);
    expect(canScheduleContent({ role: 'VIEWER' })).toBe(false);
    expect(canScheduleContent({ role: 'VIEWER', isSuperAdmin: true })).toBe(true);
    expect(canScheduleContent({ role: 'OWNER', isDemoVisitor: true })).toBe(false);
    expect(canScheduleContent({})).toBe(true);
  });
});

describe('ReadOnly', () => {
  afterEach(cleanup);
  it('can stand where a column stood, and what is beside it stays usable', () => {
    render(
      <div>
        <ReadOnly when testId="fields" className="min-w-0 lg:col-span-2"><button>Inside</button></ReadOnly>
        <button>Schedule…</button>
      </div>
    );
    expect(screen.getByTestId('fields').className).toBe('min-w-0 lg:col-span-2');
    expect((screen.getByRole('button', { name: 'Inside' }) as HTMLButtonElement).matches(':disabled')).toBe(true);
    expect((screen.getByRole('button', { name: 'Schedule…' }) as HTMLButtonElement).matches(':disabled')).toBe(false);
  });
});
