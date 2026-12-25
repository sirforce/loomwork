import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ScheduledList } from '@/components/content/scheduled-list';
import { navGroups } from '@/components/layout/sidebar';
import type { ScheduleRow } from '@/lib/content-schedule';

const row = (n: number, over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: `s${n}`, content_type: 'page', content_id: `p${n}`, content_title: `Page ${n}`, content: { status: 'draft', slug: `page-${n}`, page_type: 'tour' }, schedule_type: 'one_time',
  publish_at: `2031-01-0${n}T09:00:00.000Z`, unpublish_at: null, window_start: null, window_end: null, timezone: 'Europe/London', status: 'pending', next_execution_at: `2031-01-0${n}T09:00:00.000Z`,
  created_by: { type: 'person', name: 'ada@example.com' }, created_at: '2026-12-24T10:00:00.000Z', failure: null, ...over,
});
const FAILED = row(9, { status: 'failed', next_execution_at: null, content_title: 'Spring offer', failure: { reason: 'content_invalid', message: 'Not published: Headline is required.', at: '2031-01-09T09:00:20.000Z' } });

function setup(answer: (params: URLSearchParams, init?: RequestInit, url?: URL) => Response | null = () => null, rows: ScheduleRow[] = DEFAULT_ROWS, props?: { canSchedule?: boolean }) {
  return setupWith(answer, rows, props);
}
const DEFAULT_ROWS: ScheduleRow[] = [row(1), row(2, { content_type: 'post', content: { status: 'published', slug: 'news' }, content_title: 'News', unpublish_at: '2031-02-03T18:00:00.000Z', status: 'active', next_execution_at: '2031-02-03T18:00:00.000Z' }), row(3, { content_type: 'collection_item', content: null, content_title: 'When?', created_by: null })];
function setupWith(answer: (params: URLSearchParams, init?: RequestInit, url?: URL) => Response | null, rows: ScheduleRow[], props?: { canSchedule?: boolean }) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      calls.push(`${init?.method && init.method !== 'GET' ? `${init.method} ` : ''}${url.pathname}${url.search}`);
      const own = answer(url.searchParams, init, url);
      if (own) return own;
      const status = url.searchParams.get('status');
      if (status === 'failed') return Response.json({ data: [FAILED], meta: { count: 1, current_page: 1, total_pages: 1 } });
      const type = url.searchParams.get('content_type');
      const data = rows.filter((r) => !type || r.content_type === type);
      return Response.json({ data, meta: { count: data.length, current_page: 1, total_pages: 1 } });
    })
  );
  render(<ScheduledList {...(props ?? {})} />);
  return { calls };
}
const items = async (name = 'Upcoming schedules, soonest first') => within(await screen.findByRole('list', { name })).getAllByRole('listitem');

describe('Content → Scheduled', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is in the navigation, under Content', () => {
    expect(navGroups.find((g) => g.title === 'Content')!.items.map((i) => [i.title, i.href])).toContainEqual(['Scheduled', '/content/scheduled']);
  });

  it('lists what is to come, soonest first: the item with a link to its editor, what will happen and when, in which zone, and who scheduled it', async () => {
    const { calls } = setup();
    expect(screen.getAllByRole('status')[0]!.textContent).toMatch(/Loading the schedules…/);
    const [first, second, third] = await items();
    expect(calls[0]).toBe('/api/cms/schedules/?page=1&page_size=20&status=upcoming');
    expect(within(first!).getByRole('link', { name: 'Page 1' }).getAttribute('href')).toBe('/content/pages/tour/page-1');
    expect(first!.textContent).toMatch(/Page · Scheduled/);
    expect(first!.textContent).toMatch(/Publishes on Wednesday, January 1, 2031 at 9:00 AM \(Europe\/London\), in [\d,]+ days/);
    expect(first!.querySelector('time')!.getAttribute('datetime')).toBe('2031-01-01T09:00:00.000Z');
    expect(first!.textContent).toMatch(/Scheduled by ada@example\.com/);
    expect(first!.textContent).toMatch(/Not on the site yet/);
    // On the site by its schedule, waiting to come down
    expect(within(second!).getByRole('link', { name: 'News' }).getAttribute('href')).toBe('/content/posts/news');
    expect(second!.textContent).toMatch(/Post · On the site, to be taken down/);
    expect(second!.textContent).toMatch(/Comes off the site on Monday, February 3, 2031 at 6:00 PM \(Europe\/London\)/);
    // An item in the trash has no editor to open, and is said to be there
    expect(within(third!).queryByRole('link')).toBeNull();
    expect(third!.textContent).toMatch(/When\? \(in the trash\)/);
    expect(third!.textContent).not.toMatch(/Scheduled by/);
    // Everything fits: how many of how many is not said
    expect(screen.queryByTestId('scheduled-count')).toBeNull();
    // A Viewer's list has no way to cancel
    expect(screen.queryByRole('button', { name: /Cancel the schedule/ })).toBeNull();
  });

  it('says how many could not run, and shows them with the reason and what to do', async () => {
    setup();
    await items();
    const notice = await screen.findByTestId('scheduled-failed-notice');
    expect(notice.textContent).toMatch(/1 schedule could not run\./);
    fireEvent.click(within(notice).getByRole('button', { name: 'Show it' }));
    await waitFor(() => expect((screen.getByLabelText('Show') as HTMLSelectElement).value).toBe('failed'));
    const [failed] = await items('Schedules that could not run');
    expect(failed!.textContent).toMatch(/Spring offer/);
    expect(failed!.textContent).toMatch(/Could not run/);
    expect(failed!.textContent).toMatch(/Tried on Thursday, January 9, 2031 at 9:00 AM \(Europe\/London\)/);
    expect(failed!.textContent).toMatch(/Something required was missing or not valid, so nothing was published: Headline is required\./);
    expect(failed!.textContent).toMatch(/Put it right in the Content tab, then schedule it again or publish it\./);
  });

  it('filters by what the schedule is for and by its state', async () => {
    const { calls } = setup();
    await items();
    fireEvent.change(screen.getByLabelText('Kind of content'), { target: { value: 'post' } });
    await waitFor(() => expect(calls.at(-1)).toBe('/api/cms/schedules/?page=1&page_size=20&status=upcoming&content_type=post'));
    await waitFor(async () => expect(await items()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'completed' } });
    await waitFor(() => expect(calls.at(-1)).toBe('/api/cms/schedules/?page=1&page_size=20&status=completed&content_type=post'));
    expect([...(screen.getByLabelText('Show') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Upcoming', 'Could not run', 'Done', 'Cancelled']);
  });

  it('nothing scheduled says so, with where a schedule is made; a filter that finds nothing says that instead', async () => {
    setup(() => null, []);
    expect((await screen.findByTestId('scheduled-empty')).textContent).toBe('Nothing is scheduled. To schedule a page, a post or a collection item, open it and use “Schedule…”.');
    fireEvent.change(screen.getByLabelText('Kind of content'), { target: { value: 'post' } });
    await waitFor(() => expect(screen.getByTestId('scheduled-empty').textContent).toBe('Nothing matches these filters.'));
  });

  it('a long list is read twenty at a time; a failure to read says so in words and can be tried again', async () => {
    let fail = false;
    const many = Array.from({ length: 20 }, (_, i) => row(1, { id: `a${i}`, content_title: `Page a${i}` }));
    const { calls } = setup((params) => {
      if (params.get('status') !== 'upcoming') return null;
      if (fail) throw new TypeError('Failed to fetch');
      return params.get('page') === '2'
        ? Response.json({ data: [row(2, { id: 'b1', content_title: 'Page b1' })], meta: { count: 21, current_page: 2, total_pages: 2 } })
        : Response.json({ data: many, meta: { count: 21, current_page: 1, total_pages: 2 } });
    });
    expect(await items()).toHaveLength(20);
    expect(screen.getByTestId('scheduled-count').textContent).toBe('Showing 20 of 21');
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not reach the server. Check your connection and try again.');
    expect(await items()).toHaveLength(20);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(async () => expect(await items()).toHaveLength(21));
    expect(calls.some((c) => c.includes('page=2'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(screen.getByTestId('scheduled-count').textContent).toBe('Showing 21 of 21');
    cleanup();
    // The first read fails: nothing but the reason, and a way to ask again
    let down = true;
    setup(() => (down ? Response.json({ error: 'Requires VIEWER role or higher' }, { status: 403 }) : null));
    expect((await screen.findByRole('alert')).textContent).toMatch(/You do not have permission to see this\. Ask an Admin\./);
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await items()).toHaveLength(3);
  });

  it('says when a schedule that is done ran and when a cancelled one was cancelled, and names the list for what it shows', async () => {
    setup((params) => {
      const status = params.get('status');
      if (status === 'completed') return Response.json({ data: [row(1, { status: 'completed', next_execution_at: null, last_executed_at: '2031-01-01T09:00:07.000Z' })], meta: { count: 1, current_page: 1, total_pages: 1 } });
      if (status === 'cancelled') return Response.json({ data: [row(2, { status: 'cancelled', next_execution_at: null, updated_at: '2030-12-30T15:00:00.000Z' })], meta: { count: 1, current_page: 1, total_pages: 1 } });
      return null;
    });
    await items();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'completed' } });
    const [done] = await items('Schedules that are done');
    expect(done!.textContent).toMatch(/Ran on Wednesday, January 1, 2031 at 9:00 AM \(Europe\/London\)/);
    expect(done!.textContent).toMatch(/Was to publish on/);
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'cancelled' } });
    const [cancelled] = await items('Cancelled schedules');
    expect(cancelled!.textContent).toMatch(/Cancelled on Monday, December 30, 2030 at 3:00 PM \(Europe\/London\)/);
  });

  it('a schedule that is past due and has not run is marked, with what is probably wrong', async () => {
    const late = new Date(Date.now() - 10 * 60_000).toISOString();
    setup(() => null, [row(1, { publish_at: late, next_execution_at: late, timezone: 'UTC' })]);
    const [overdue] = await items();
    expect(within(overdue!).getByTestId('scheduled-overdue').textContent).toMatch(/has not run yet\. The job worker may not be running\. Ask an Admin, or publish it now\.$/);
  });

  it('an Editor cancels a schedule from its row, after the same question as in the editor', async () => {
    let cancelled = false;
    const { calls } = setup((params, init) => {
      if (init?.method === 'DELETE') { cancelled = true; return Response.json({ status: 'accepted' }, { status: 202 }); }
      if (params.get('status') === 'upcoming' && cancelled) return Response.json({ data: [DEFAULT_ROWS[1]], meta: { count: 1, current_page: 1, total_pages: 1 } });
      return null;
    }, DEFAULT_ROWS, { canSchedule: true });
    const [first] = await items();
    const button = within(first!).getByRole('button', { name: 'Cancel the schedule of Page 1' });
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/This page will not be published on Wednesday, January 1, 2031 at 9:00 AM \(Europe\/London\)\. Nothing else changes\./);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep the schedule' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
    fireEvent.click(button);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel schedule' }));
    await waitFor(() => expect(calls).toContain('DELETE /api/cms/content/page/p1/schedule/'));
    await waitFor(() => expect(screen.getByTestId('scheduled-said').textContent).toBe('The schedule of Page 1 is cancelled. Nothing else changed.'));
    await waitFor(async () => expect(await items()).toHaveLength(1));
  });

  it('every control is tall enough to press, and has a name', async () => {
    setup();
    await items();
    for (const control of [screen.getByLabelText('Kind of content'), screen.getByLabelText('Show'), ...screen.getAllByRole('button')]) expect(control.className, control.textContent ?? '').toMatch(/\b(h-11|min-h-11)\b/);
    for (const link of screen.getAllByRole('link')) expect(link.className).toMatch(/\bmin-h-11\b/);
  });
});
