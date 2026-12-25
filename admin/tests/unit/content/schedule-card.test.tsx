import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ScheduleCard } from '@/components/content/schedule-card';
import type { Schedule } from '@/lib/content-schedule';

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 's1', schedule_type: 'one_time', publish_at: '2031-01-06T09:00:00.000Z', unpublish_at: null, recurring_rule: null, window_start: null, window_end: null, timezone: 'Europe/London', status: 'pending',
  next_execution_at: '2031-01-06T09:00:00.000Z', last_executed_at: null, execution_count: 0, created_by: { type: 'person', name: 'ada@example.com' }, created_at: '2026-12-24T10:00:00.000Z', failure: null, ...over,
});

interface Options {
  /** What the item's schedule is at first; null: it never had one */
  first?: Schedule | null;
  save?: (body: Record<string, unknown>) => Response;
  cancel?: () => Response;
  read?: () => Response;
  props?: Partial<Parameters<typeof ScheduleCard>[0]>;
}
function setup({ first = null, save, cancel, read, props }: Options = {}) {
  let current = first;
  const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, path: decodeURIComponent(url.pathname), ...(body && { body }) });
      if (url.pathname.endsWith('/admin/content-items/')) return Response.json({ data: [{ id: 'pg1' }] });
      if (method === 'POST') {
        if (save) return save(body!);
        current = schedule({ publish_at: String(body!.publish_at), unpublish_at: (body!.unpublish_at as string | undefined) ?? null, timezone: String(body!.timezone), next_execution_at: String(body!.publish_at) });
        return Response.json({ data: { ...current, replaced: false } }, { status: 202 });
      }
      if (method === 'DELETE') {
        if (cancel) return cancel();
        current = current && { ...current, status: 'cancelled', next_execution_at: null };
        return Response.json({ status: 'accepted' }, { status: 202 });
      }
      if (read) return read();
      return current ? Response.json({ data: current }) : Response.json({ code: 'NOT_FOUND', message: 'Schedule not found' }, { status: 404 });
    })
  );
  const onChange = vi.fn();
  const element = (more: object = {}) => <ScheduleCard item={{ type: 'page', pageType: 'tour', slug: 'fjord' }} what="page" status="draft" canSchedule environment={{ name: 'Development', type: 'DEVELOPMENT' }} onChange={onChange} {...props} {...more} />;
  const shown = render(element());
  return { calls, onChange, rerender: (more: object) => shown.rerender(element(more)) };
}
const card = () => screen.getByRole('region', { name: 'Schedule' });
const fill = (dialog: HTMLElement, label: string, value: string) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });

describe('ScheduleCard', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('an item with no schedule says so, and offers to make one', async () => {
    const { onChange } = setup();
    expect(card().textContent).toMatch(/Loading the schedule…/);
    expect(await within(card()).findByText('Not scheduled.')).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Schedule…' })).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: /Cancel schedule|Change/ })).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(null);
    // The region that says what was done is there before anything was
    expect(within(card()).getByTestId('schedule-said').textContent).toBe('');
    expect(within(card()).getByTestId('schedule-said').getAttribute('role')).toBe('status');
  });

  it('a schedule to come says when, in which zone, how far off, and who made it', async () => {
    const { onChange } = setup({ first: schedule({ unpublish_at: '2031-02-03T18:00:00.000Z' }) });
    await within(card()).findByText('Scheduled');
    const times = [...card().querySelectorAll('time')];
    expect(times.map((t) => t.getAttribute('datetime'))).toEqual(['2031-01-06T09:00:00.000Z', '2031-02-03T18:00:00.000Z', '2026-12-24T10:00:00.000Z']);
    // Every scheduled time has its zone beside it
    expect(card().textContent).toMatch(/Publishes on Monday, January 6, 2031 at 9:00 AM \(Europe\/London\)/);
    expect(card().textContent).toMatch(/Comes off the site on Monday, February 3, 2031 at 6:00 PM \(Europe\/London\)/);
    expect(card().textContent).not.toMatch(/Times are in/);
    expect(card().textContent).toMatch(/in \d[\d,]* days/);
    expect(card().textContent).toMatch(/Scheduled by ada@example\.com on Dec 24, 2026/);
    expect(within(card()).getByTestId('schedule-does').textContent).toBe('This page is published with whatever has been saved by then, including changes made after today.');
    // The region is named by the card's own title
    expect(document.getElementById(card().getAttribute('aria-labelledby')!)!.textContent).toBe('Schedule');
    expect(within(card()).getByRole('button', { name: 'Change…' })).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Cancel schedule' })).toBeTruthy();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending' }));
  });

  it('an item that is on the site already says that it is still scheduled, and what will go on the site then', async () => {
    setup({ first: schedule(), props: { status: 'published' } });
    await within(card()).findByText('Scheduled');
    expect(within(card()).getByTestId('schedule-does').textContent).toBe('Every change saved to this page by then goes on the site, finished or not (the same as pressing “Publish changes” at that moment). Until then the site stays as it is now.');
  });

  it('making a schedule: a date, a time and a zone; says exactly what will happen; sends the moment', async () => {
    const { calls, onChange } = setup();
    const opener = await within(card()).findByRole('button', { name: 'Schedule…' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Schedule this page' })).toBeTruthy();
    // Something sensible is filled in already, and every control has a name
    expect((within(dialog).getByLabelText('Date') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((within(dialog).getByLabelText('Time') as HTMLInputElement).value).toBe('09:00');
    expect((within(dialog).getByLabelText('Date') as HTMLInputElement).type).toBe('date');
    expect((within(dialog).getByLabelText('Time') as HTMLInputElement).type).toBe('time');
    fill(dialog, 'Date', '2031-01-06');
    fill(dialog, 'Time', '09:30');
    fill(dialog, 'Time zone', 'Asia/Tokyo');
    const sentence = within(dialog).getByTestId('schedule-sentence');
    expect(sentence.textContent).toMatch(/^On Monday, January 6, 2031 at 9:30 AM \(Asia\/Tokyo\), in [\d,]+ days, this page is published with whatever has been saved by then, including changes made after today\.$/);
    expect(sentence.closest('[aria-live="polite"]')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.find((c) => c.method === 'POST')).toEqual({ method: 'POST', path: '/api/cms/content/page/pg1/schedule/', body: { schedule_type: 'one_time', publish_at: '2031-01-06T00:30:00.000Z', timezone: 'Asia/Tokyo' } });
    // The card shows it, says so, and the keyboard is back on a button of the card
    await within(card()).findByText('Scheduled');
    await waitFor(() => expect(within(card()).getByTestId('schedule-said').textContent).toMatch(/^Scheduled for Monday, January 6, 2031 at 9:30 AM \(Asia\/Tokyo\)\.$/));

    await waitFor(() => expect(document.activeElement).toBe(within(card()).getByRole('button', { name: 'Change…' })));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending', timezone: 'Asia/Tokyo' }));
  });

  it('a time to take it down is optional, and must be after the time it goes up', async () => {
    const { calls } = setup();
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    const dialog = await screen.findByRole('dialog');
    fill(dialog, 'Date', '2031-01-06');
    fill(dialog, 'Time zone', 'UTC');
    expect(within(dialog).queryByLabelText('Take-down date')).toBeNull();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Also take it down at a time' }));
    // The take-down starts on the day it is published; and while it is not filled in, the sentence still says when that is
    expect((within(dialog).getByLabelText('Take-down date') as HTMLInputElement).value).toBe('2031-01-06');
    expect(within(dialog).getByTestId('schedule-sentence').textContent).toMatch(/this page is published with whatever has been saved by then/);
    fill(dialog, 'Take-down time', '08:00');
    // What is certain is said at once, before anything is asked for
    const field = within(dialog).getByLabelText('Take-down time');
    expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('This must be after the time it is published.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    // Nothing is sent; the field says what is wrong and is tied to it; the keyboard goes there
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('This must be after the time it is published.');
    await waitFor(() => expect(document.activeElement).toBe(field));
    fill(dialog, 'Take-down time', '18:00');
    expect(within(dialog).getByTestId('schedule-sentence').textContent).toMatch(/It comes off the site on Monday, January 6, 2031 at 6:00 PM \(UTC\)\.$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ schedule_type: 'one_time', publish_at: '2031-01-06T09:00:00.000Z', unpublish_at: '2031-01-06T18:00:00.000Z', timezone: 'UTC' }));
  });

  it('refuses a time that has passed and a date that is none before anything is sent, and says what a skipped clock time means', async () => {
    const { calls } = setup();
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    const dialog = await screen.findByRole('dialog');
    fill(dialog, 'Date', '2020-01-06');
    // Said as soon as the date is there, without pressing anything
    const date = within(dialog).getByLabelText('Date');
    expect(document.getElementById(date.getAttribute('aria-describedby')!)!.textContent).toBe('That day has passed. Choose one that is still to come, or publish now.');
    expect(within(dialog).queryByTestId('schedule-sentence')).toBeNull();
    // What is merely missing is said when the person asks to schedule
    fill(dialog, 'Date', '');
    expect(document.getElementById(date.getAttribute('aria-describedby')!)!.textContent).toBe('');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(document.getElementById(date.getAttribute('aria-describedby')!)!.textContent).toBe('Choose a date.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    // London, 30 March 2031: the clocks go from 01:00 to 02:00
    fill(dialog, 'Date', '2031-03-30');
    fill(dialog, 'Time', '01:30');
    fill(dialog, 'Time zone', 'Europe/London');
    expect(within(dialog).getByTestId('schedule-clock-note').textContent).toBe('1:30 AM does not exist on that day in Europe/London, because the clocks go forward. It will run at 2:30 AM.');
    expect(within(dialog).getByTestId('schedule-sentence').textContent).toMatch(/at 2:30 AM \(Europe\/London\)/);
  });

  it('changing a schedule starts from what it says, in its own zone, and says that it takes its place', async () => {
    const { calls } = setup({ first: schedule({ timezone: 'America/New_York', publish_at: '2031-01-06T14:00:00.000Z', unpublish_at: '2031-02-03T23:00:00.000Z' }) });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Change…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Change the schedule' })).toBeTruthy();
    expect((within(dialog).getByLabelText('Date') as HTMLInputElement).value).toBe('2031-01-06');
    expect((within(dialog).getByLabelText('Time') as HTMLInputElement).value).toBe('09:00');
    expect((within(dialog).getByLabelText('Time zone') as HTMLSelectElement).value).toBe('America/New_York');
    expect((within(dialog).getByRole('checkbox', { name: 'Also take it down at a time' }) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText('Take-down time') as HTMLInputElement).value).toBe('18:00');
    expect(dialog.textContent).toMatch(/This takes the place of the schedule there is now\./);
    fill(dialog, 'Time', '10:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change schedule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ publish_at: '2031-01-06T15:00:00.000Z', unpublish_at: '2031-02-03T23:00:00.000Z', timezone: 'America/New_York' }));
  });

  it('what the API refuses is said in words, with a way forward, and the dialog stays to try again', async () => {
    let answer: () => Response = () => { throw new TypeError('Failed to fetch'); };
    const { onChange } = setup({ save: () => answer() });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    const dialog = await screen.findByRole('dialog');
    fill(dialog, 'Date', '2031-01-06');
    const go = within(dialog).getByRole('button', { name: 'Schedule' }) as HTMLButtonElement;
    fireEvent.click(go);
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Could not reach the server. Check your connection and try again.');
    expect(go.disabled).toBe(false);
    answer = () => Response.json({ error: 'Requires EDITOR role or higher' }, { status: 403 });
    fireEvent.click(go);
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe('You do not have permission to schedule here. Ask an Admin.'));
    answer = () => Response.json({ code: 'REVIEW_OPEN', message: 'This item is in review. Finish the review first: a schedule would publish it past the reviewers.' }, { status: 409 });
    fireEvent.click(go);
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toMatch(/This item is in review\. Finish the review first/));
    answer = () => Response.json({ code: 'VALIDATION_ERROR', message: 'publish_at is in the past. Choose a time that is still to come, or publish now.' }, { status: 400 });
    fireEvent.click(go);
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toMatch(/publish_at is in the past/));
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' }));
    // Escape closes it, and the keyboard is back on the button that opened it
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(within(card()).getByRole('button', { name: 'Schedule…' })));
  });

  it('cancelling asks first, says what does and does not change, and says when it is done', async () => {
    const { calls, onChange } = setup({ first: schedule() });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Cancel schedule' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Cancel the schedule?' })).toBeTruthy();
    expect(dialog.textContent).toMatch(/This page will not be published on Monday, January 6, 2031 at 9:00 AM \(Europe\/London\)\. Nothing else changes\./);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep the schedule' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(within(card()).getByRole('button', { name: 'Cancel schedule' })));
    fireEvent.click(within(card()).getByRole('button', { name: 'Cancel schedule' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel schedule' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    await waitFor(() => expect(within(card()).getByTestId('schedule-said').textContent).toBe('The schedule is cancelled. Nothing else changed.'));
    expect(await within(card()).findByText('Not scheduled.')).toBeTruthy();
    expect(card().textContent).toMatch(/The last schedule was cancelled\./);
    await waitFor(() => expect(document.activeElement).toBe(within(card()).getByRole('button', { name: 'Schedule…' })));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'cancelled' }));
  });

  it('a schedule that ran while the dialog was open is said to have run, not cancelled', async () => {
    setup({ first: schedule(), cancel: () => Response.json({ code: 'NOT_SCHEDULED', message: 'There is no schedule waiting to cancel. It has already run.', details: { status: 'completed' } }, { status: 409 }) });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Cancel schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel schedule' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/There is no schedule waiting to cancel\. It has already run\./);
  });

  it('a schedule that could not run says why in words, and what to do next', async () => {
    setup({ first: schedule({ status: 'failed', next_execution_at: null, failure: { reason: 'content_invalid', message: 'Not published: Headline is required.', at: '2031-01-06T09:00:20.000Z' } }) });
    const failed = await within(card()).findByTestId('schedule-failed');
    expect(failed.textContent).toMatch(/Could not run/);
    expect(failed.textContent).toMatch(/Something required was missing or not valid, so nothing was published: Headline is required\./);
    expect(failed.textContent).not.toMatch(/Not published/);
    expect(failed.textContent).toMatch(/Put it right in the Content tab, then schedule it again or publish it\./);
    // The time it was meant for, and that it is over
    expect(failed.textContent).toMatch(/It was due on Monday, January 6, 2031 at 9:00 AM \(Europe\/London\)\./);
    expect(failed.querySelector('time')!.getAttribute('datetime')).toBe('2031-01-06T09:00:00.000Z');
    expect(failed.textContent).toMatch(/It will not be tried again automatically\./);
    // (Not by colour alone: the words say it)
    expect(within(card()).getByRole('button', { name: 'Schedule again…' })).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: 'Cancel schedule' })).toBeNull();
    // It can be dismissed: it has been seen
    fireEvent.click(within(card()).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(within(card()).getByTestId('schedule-said').textContent).toBe('Dismissed.'));
    expect(await within(card()).findByText('Not scheduled.')).toBeTruthy();
  });

  it('on the site by a schedule, waiting to be taken down: says so, and cancelling keeps it on the site', async () => {
    setup({ first: schedule({ status: 'active', unpublish_at: '2031-02-03T18:00:00.000Z', last_executed_at: '2031-01-06T09:00:05.000Z' }), props: { status: 'published' } });
    await within(card()).findByText('On the site, to be taken down');
    expect(card().textContent).toMatch(/Comes off the site on Monday, February 3, 2031 at 6:00 PM \(Europe\/London\)/);
    expect(card().textContent).toMatch(/To change the take-down time, cancel and schedule again\./);
    expect(within(card()).queryByRole('button', { name: 'Change…' })).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: 'Cancel schedule' }));
    expect((await screen.findByRole('dialog')).textContent).toMatch(/This page will not be taken off the site on Monday, February 3, 2031 at 6:00 PM \(Europe\/London\)\. It stays on the site\. Nothing else changes\./);
  });

  it('a schedule of another kind, made through the API, is shown as what it is and can only be cancelled', async () => {
    setup({ first: schedule({ schedule_type: 'recurring', publish_at: null, next_execution_at: '2031-01-06T09:00:00.000Z', window_start: '09:00', window_end: '17:00' }) });
    await within(card()).findByText('Scheduled');
    expect(card().textContent).toMatch(/A recurring schedule made through the API\. It cannot be changed here\./);
    expect(card().textContent).toMatch(/Next: Monday, January 6, 2031 at 9:00 AM \(Europe\/London\)/);
    expect(within(card()).queryByRole('button', { name: 'Change…' })).toBeNull();
    expect(within(card()).getByRole('button', { name: 'Cancel schedule' })).toBeTruthy();
    cleanup();
    setup({ first: schedule({ schedule_type: 'embargo' }) });
    await within(card()).findByText('Scheduled');
    expect(card().textContent).toMatch(/An embargo made through the API\. It publishes at the time below and hides nothing until then\. It cannot be changed here\./);
    expect(card().textContent).toMatch(/Publishes on Monday, January 6, 2031 at 9:00 AM \(Europe\/London\)/);
  });

  it('what ran or was cancelled before is said under "Not scheduled"', async () => {
    setup({ first: schedule({ status: 'completed', next_execution_at: null, last_executed_at: '2031-01-06T09:00:05.000Z' }) });
    await within(card()).findByText('Not scheduled.');
    expect(card().textContent).toMatch(/The last schedule ran on /);
    expect(card().querySelector('time')!.getAttribute('datetime')).toBe('2031-01-06T09:00:05.000Z');
  });

  it('a Viewer sees the schedule and cannot change it; a schedule that cannot be read can be asked for again', async () => {
    setup({ first: schedule(), props: { canSchedule: false } });
    await within(card()).findByText('Scheduled');
    expect(within(card()).queryByRole('button')).toBeNull();
    expect(card().textContent).toMatch(/Editors can change or cancel it\./);
    cleanup();
    setup({ props: { canSchedule: false } });
    await within(card()).findByText('Not scheduled.');
    expect(card().textContent).toMatch(/Editors can schedule it\./);
    cleanup();
    let fail = true;
    setup({ read: () => (fail ? Response.json({ message: 'The content API did not answer.' }, { status: 502 }) : Response.json({ data: schedule() })) });
    expect((await within(card()).findByRole('alert')).textContent).toMatch(/did not answer/);
    fail = false;
    fireEvent.click(within(card()).getByRole('button', { name: 'Try again' }));
    await within(card()).findByText('Scheduled');
  });

  it('when its time has come the card asks again by itself, and says what became of the schedule', async () => {
    const soon = new Date(Date.now() + 300).toISOString();
    let ran = false;
    setup({
      first: schedule({ publish_at: soon, next_execution_at: soon }),
      read: () => Response.json({ data: ran ? schedule({ status: 'failed', next_execution_at: null, failure: { reason: 'hook_refused', message: 'Not yet.', at: soon } }) : schedule({ publish_at: soon, next_execution_at: soon }) }),
    });
    await within(card()).findByText('Scheduled');
    ran = true;
    // (A little after its time: the worker looks every minute)
    const failed = await within(card()).findByTestId('schedule-failed', undefined, { timeout: 8_000 });
    expect(failed.textContent).toMatch(/A publish hook refused it, so nothing was published\. It said: Not yet\./);
    // What happened by itself is announced
    expect(within(card()).getByTestId('schedule-said').textContent).toBe('The schedule could not run.');
  }, 12_000);

  it('the zones are offered by city, the reader\'s own first, and the one a schedule was made for is among them', async () => {
    setup({ first: schedule({ timezone: 'Asia/Kolkata', publish_at: '2031-01-06T03:30:00.000Z' }) });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Change…' }));
    const dialog = await screen.findByRole('dialog');
    const zone = within(dialog).getByLabelText('Time zone') as HTMLSelectElement;
    expect(zone.value).toBe('Asia/Kolkata');
    expect((within(dialog).getByLabelText('Time') as HTMLInputElement).value).toBe('09:00');
    const groups = [...zone.querySelectorAll('optgroup')].map((g) => g.label);
    expect(groups).toEqual(['Your time zone', 'All time zones, by city']);
    expect(zone.querySelector('option[value="Asia/Kolkata"]')!.textContent).toBe('Kolkata (Asia), GMT+5:30');
    expect(zone.querySelector('option[value="Europe/London"]')?.textContent ?? 'London (Europe), GMT+0').toBe('London (Europe), GMT+0');
    // The reader's own time is said beside the sentence when it is another zone
    if (new Intl.DateTimeFormat().resolvedOptions().timeZone !== 'Asia/Kolkata') expect(within(dialog).getByTestId('schedule-local').textContent).toMatch(/^That is .* your time\.$/);
  });

  it('for an item that is on the site, a schedule may only take it down', async () => {
    const { calls } = setup({ props: { status: 'published' }, save: () => Response.json({ data: schedule({ status: 'active', publish_at: null, unpublish_at: '2031-02-03T18:00:00.000Z', next_execution_at: '2031-02-03T18:00:00.000Z', timezone: 'UTC' }) }, { status: 202 }) });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('radio', { name: /Publish what is saved by then/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Only take it off the site/ }));
    expect(within(dialog).queryByLabelText('Date')).toBeNull();
    expect(within(dialog).getByText('Take it off the site on (unpublish)')).toBeTruthy();
    fill(dialog, 'Time zone', 'UTC');
    fill(dialog, 'Take-down date', '2031-02-03');
    fill(dialog, 'Take-down time', '18:00');
    expect(within(dialog).getByTestId('schedule-sentence').textContent).toMatch(/^On Monday, February 3, 2031 at 6:00 PM \(UTC\), in [\d,]+ days, this page comes off the site\. Until then it stays on the site, and changes you publish still go on it\.$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ schedule_type: 'one_time', unpublish_at: '2031-02-03T18:00:00.000Z', timezone: 'UTC' }));
    await waitFor(() => expect(within(card()).getByTestId('schedule-said').textContent).toBe('Scheduled to come off the site on Monday, February 3, 2031 at 6:00 PM (UTC).'));
    await within(card()).findByText('On the site, to be taken down');
    cleanup();
    // An item that is not on the site has nothing to take down: the choice is not offered
    setup();
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    expect(within(await screen.findByRole('dialog')).queryByRole('radio')).toBeNull();
  });

  it('a schedule that is past due and has not run says so, with what is probably wrong and what to do', async () => {
    const late = new Date(Date.now() - 10 * 60_000).toISOString();
    setup({ first: schedule({ publish_at: late, next_execution_at: late, timezone: 'UTC' }) });
    const overdue = await within(card()).findByTestId('schedule-overdue');
    expect(overdue.textContent).toMatch(/^This was due at .* \(UTC\) and has not run yet\. The job worker may not be running\. Ask an Admin, or publish it now\.$/);
    // (Nothing "in N minutes" is said of a time that has passed)
    expect(card().textContent).not.toMatch(/in \d+ minutes|any moment now/);
  });

  it('the dialog can be asked for from outside the card, and the card reads again when it is told the schedule changed', async () => {
    const { calls, rerender } = setup({ first: null });
    await within(card()).findByText('Not scheduled.');
    rerender({ openSignal: 1 });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const reads = calls.filter((c) => c.method === 'GET' && c.path.endsWith('/schedule/')).length;
    rerender({ refreshSignal: 1 });
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path.endsWith('/schedule/')).length).toBe(reads + 1));
    // A Viewer's card does not open it
    cleanup();
    const viewer = setup({ props: { canSchedule: false } });
    await within(card()).findByText('Not scheduled.');
    viewer.rerender({ openSignal: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('outside Development the sentence names the environment', async () => {
    setup({ props: { environment: { name: 'Production', type: 'PRODUCTION' } } });
    fireEvent.click(await within(card()).findByRole('button', { name: 'Schedule…' }));
    const dialog = await screen.findByRole('dialog');
    fill(dialog, 'Date', '2031-01-06');
    expect(within(dialog).getByTestId('schedule-sentence').textContent).toMatch(/^In Production: on Monday, January 6, 2031/);
    expect(dialog.textContent).toMatch(/Who may read it does not change\. If something required is missing at that time, nothing is published and the Schedule card says why\./);
  });

  it('every control can be pressed on a phone: 44 pixels high', async () => {
    setup({ first: schedule() });
    await within(card()).findByText('Scheduled');
    // (While a dialog is open the page behind it is not reachable: its buttons are looked at first)
    const onCard = within(card()).getAllByRole('button');
    fireEvent.click(within(card()).getByRole('button', { name: 'Change…' }));
    const dialog = await screen.findByRole('dialog');
    for (const control of [...onCard, ...within(dialog).getAllByRole('button', { name: /schedule|Cancel/i }), within(dialog).getByLabelText('Date'), within(dialog).getByLabelText('Time'), within(dialog).getByLabelText('Time zone')]) {
      expect(control.className, control.textContent ?? '').toMatch(/\b(h-11|min-h-11)\b/);
    }
  });
});
