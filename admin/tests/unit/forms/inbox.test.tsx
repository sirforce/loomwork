import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/content/forms/f1/entries' }));

import { Inbox, summarize } from '@/components/forms/inbox/inbox';
import { SubmissionDetail } from '@/components/forms/inbox/submission-detail';
import { bodyOf, contactDef, makeForm, mockFetch, renderInWorkspace } from './helpers';

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  form_id: 'f1',
  version: 2,
  answers: { name: `Person ${id}`, email: `${id}@example.com`, topic: 'catering', guests: 12 },
  status: 'new',
  tags: [],
  spam: false,
  starred: false,
  read: false,
  created_at: '2026-12-16T10:00:00Z',
  ...over,
});

const list = { data: [row('s1'), row('s2', { read: true, status: 'done', disposition: 'qualified' })], meta: { count: 2, next_page: null, previous_page: null } };

describe('Inbox', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists entries with summaries and hides spam by default', async () => {
    const fetch = mockFetch({ 'GET /api/forms/f1/submissions': list });
    renderInWorkspace(<Inbox />);
    expect(await screen.findAllByText('Person s1')).toHaveLength(2); // table and phone cards
    const url = new URL(String(fetch.mock.calls[0]![0]), 'http://x');
    expect(url.searchParams.get('spam')).toBe('false');
    expect(url.searchParams.get('page_size')).toBe('25');
  });

  it('filters by status through the API', async () => {
    const fetch = mockFetch({ 'GET /api/forms/f1/submissions': list });
    renderInWorkspace(<Inbox />);
    await screen.findAllByText('Person s1');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'done' } });
    await waitFor(() => expect(new URL(String(fetch.mock.calls.at(-1)![0]), 'http://x').searchParams.get('status')).toBe('done'));
  });

  it('runs bulk actions with { ids, set }', async () => {
    const fetch = mockFetch({ 'GET /api/forms/f1/submissions': list, 'PATCH /api/forms/f1/submissions': { data: { updated: 2 } } });
    renderInWorkspace(<Inbox />);
    await screen.findAllByText('Person s1');
    fireEvent.click(screen.getByLabelText('Select all on this page'));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    fireEvent.change(within(bar).getByLabelText('Set status'), { target: { value: 'in_progress' } });
    await waitFor(() => expect(fetch.mock.calls.some((c) => (c[1] as RequestInit)?.method === 'PATCH')).toBe(true));
    const call = fetch.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!;
    expect(String(call[0])).toBe('/api/forms/f1/submissions');
    expect(bodyOf(call)).toEqual({ ids: ['s1', 's2'], set: { status: 'in_progress' } });
  });

  it('stars an entry optimistically', async () => {
    const fetch = mockFetch({ 'GET /api/forms/f1/submissions': list, 'PATCH /api/forms/submissions/s1': { data: row('s1', { starred: true }) } });
    renderInWorkspace(<Inbox />);
    await screen.findAllByText('Person s1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Star Person s1' })[0]!);
    expect(screen.getAllByRole('button', { name: 'Unstar Person s1' }).length).toBeGreaterThan(0);
    const call = fetch.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!;
    expect(bodyOf(call)).toEqual({ starred: true });
  });

  it('links exports with the current filters', async () => {
    mockFetch({ 'GET /api/forms/f1/submissions': list });
    renderInWorkspace(<Inbox />);
    await screen.findAllByText('Person s1');
    fireEvent.pointerDown(screen.getByRole('button', { name: /export/i }), { button: 0, ctrlKey: false });
    const csv = await screen.findByRole('menuitem', { name: /csv/i });
    expect(csv.getAttribute('href')).toBe('/api/forms/f1/export.csv?spam=false&sort=-created_at');
  });

  it('summarizes entries by name and email', () => {
    const s = { ...row('x'), answers: { name: 'Ada', email: 'ada@example.com', topic: 'catering' } };
    expect(summarize(contactDef, { ...s, formId: 'f1', score: null, hidden: {}, meta: {}, disposition: null, assignee: null, dueAt: null, ending: null, pipeline: null, createdAt: '', updatedAt: null } as never)).toEqual({
      title: 'Ada',
      detail: 'ada@example.com · Catering',
    });
  });
});

describe('SubmissionDetail', () => {
  afterEach(() => vi.unstubAllGlobals());

  const form = makeForm({
    settings: {
      pipeline: {
        steps: [
          { id: 'notify-1', type: 'notify', config: { to: ['a@example.com'], subject: 'x' } },
          { id: 'review-1', name: 'Manager review', type: 'review', config: { reviewers: ['boss@example.com'], instructions: 'Check the budget' } },
        ],
      },
    },
  });

  /** What the API says the response offers a reviewer now (spec 068) */
  const REVIEW = {
    waiting: 'review',
    step: 'review-1',
    name: 'Manager review',
    mode: 'all',
    reviewers: ['boss@example.com', 'legal@example.com'],
    decisions: [{ by: 'legal@example.com', outcome: 'approve', comment: 'Fine by legal', at: '2026-12-16T11:00:00Z' }],
    requested_at: '2026-12-16T10:00:00Z',
    expires_at: '2026-12-23T10:00:00Z',
    changes: { round: 1, max_rounds: 3, at_limit: false },
    outcomes: [
      { id: 'approve', label: 'Approve', comment: 'optional', style: 'primary' },
      { id: 'reject', label: 'Reject', comment: 'optional', style: 'danger' },
      { id: 'request_changes', label: 'Request changes', comment: 'required', style: 'neutral' },
      { id: 'escalate', label: 'Escalate to the board', comment: 'required', style: 'neutral' },
    ],
  };
  const TOKEN = `v1.1800000000.${'a'.repeat(43)}`;

  const detailRoutes = (extra: Record<string, unknown> = {}) => ({
    'GET /api/forms/submissions/s1': { data: { ...row('s1', { status: 'in_review', pipeline: { current: 'review-1', status: 'waiting_review' }, meta: { utm_source: 'ads' } }), review: REVIEW } },
    'GET /api/forms/submissions/s1/events': { data: [{ id: 'e1', type: 'created', actor: null, data: {}, created_at: '2026-12-16T10:00:00Z' }, { id: 'e2', type: 'email_sent', actor: null, data: { to: ['a@example.com'] }, created_at: '2026-12-16T10:00:01Z' }] },
    'GET /api/forms/f1/versions': { data: [{ version: 2, definition: contactDef, published_at: '2026-12-01T00:00:00Z' }] },
    'PATCH /api/forms/submissions/s1': { data: null },
    ...extra,
  });

  it('renders answers with labels, marks the entry read, and shows the timeline', async () => {
    const fetch = mockFetch(detailRoutes());
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    expect(await screen.findByText('How many guests?')).toBeTruthy();
    expect(screen.getByText('Catering')).toBeTruthy();
    expect(screen.getByRole('link', { name: 's1@example.com' }).getAttribute('href')).toBe('mailto:s1@example.com');
    expect(await screen.findByText('Email sent to a@example.com')).toBeTruthy();
    expect(screen.getByText('ads')).toBeTruthy();
    const read = fetch.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')!;
    expect(bodyOf(read)).toEqual({ read: true });
  });

  it('shows the ending with its merge tags filled in from the answers', async () => {
    const withEnding = { ...contactDef, endings: [{ id: 'thanks', title: 'Thank you, {name}!' }] };
    mockFetch(
      detailRoutes({
        'GET /api/forms/submissions/s1': { data: row('s1', { ending: 'thanks' }) },
        'GET /api/forms/f1/versions': { data: [{ version: 2, definition: withEnding, published_at: '2026-12-01T00:00:00Z' }] },
      })
    );
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    expect(await screen.findByText('Thank you, Person s1!')).toBeTruthy();
  });

  it('shows who was asked and who has decided, and decides only after a confirmation', async () => {
    const fetch = mockFetch(detailRoutes({ 'POST /api/forms/submissions/s1/review': { data: { ok: true } } }));
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    expect(await screen.findByText(/waiting for review: manager review/i)).toBeTruthy();
    expect(screen.getByText('All 2 reviewers must approve. One rejection ends the review.')).toBeTruthy();
    const reviewers = screen.getByRole('list', { name: 'Reviewers' });
    expect(within(reviewers).getByText('boss@example.com').parentElement!.textContent).toContain('has not decided');
    expect(within(reviewers).getByText('legal@example.com').parentElement!.textContent).toContain('Approve');
    expect(within(reviewers).getByText('“Fine by legal”')).toBeTruthy();

    // Choosing an outcome does not decide: it asks for a confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(false);
    fireEvent.change(screen.getByLabelText('Comment (optional)'), { target: { value: 'Looks good' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: Approve' }));
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(true));
    const call = fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/review')!;
    expect(bodyOf(call)).toEqual({ decision: 'approve', comment: 'Looks good' });
  });

  it('offers the step\'s own outcomes and insists on a comment where one is required', async () => {
    const fetch = mockFetch(detailRoutes({ 'POST /api/forms/submissions/s1/review': { data: { ok: true } } }));
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    fireEvent.click(await screen.findByRole('button', { name: 'Request changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: Request changes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Say what needs to change: it is sent to the respondent.');
    expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(false);
    fireEvent.change(screen.getByLabelText('What needs to change (sent to the respondent)'), { target: { value: 'Add the venue' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: Request changes' }));
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(true));
    expect(bodyOf(fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/review')!)).toEqual({ decision: 'request_changes', comment: 'Add the venue' });
  });

  describe('opened from an email action link', () => {
    const open = (search: string) => window.history.replaceState(null, '', `/content/forms/f1/entries/s1${search}`);
    afterEach(() => open(''));

    it('preselects the outcome and waits for a confirmation; the token leaves the address bar and goes with the decision', async () => {
      open(`?decide=escalate&t=${TOKEN}`);
      const fetch = mockFetch(
        detailRoutes({
          'POST /api/forms/submissions/s1/review/link': { data: { state: 'ok', step: 'review-1', name: 'Manager review', outcome: REVIEW.outcomes[3] } },
          'POST /api/forms/submissions/s1/review': { data: { ok: true } },
        })
      );
      renderInWorkspace(<SubmissionDetail sid="s1" />, form);
      expect(await screen.findByText('You opened a link to choose “Escalate to the board”. Nothing is decided until you confirm.')).toBeTruthy();
      expect(window.location.search).toBe('');
      expect(bodyOf(fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/review/link')!)).toEqual({ decision: 'escalate', token: TOKEN });
      // Opening the link decided nothing
      expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(false);
      fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'Above my limit' } });
      fireEvent.click(screen.getByRole('button', { name: 'Confirm: Escalate to the board' }));
      await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(true));
      expect(bodyOf(fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/review')!)).toEqual({ decision: 'escalate', comment: 'Above my limit', token: TOKEN });
    });

    it('says who the link was for when someone else opens it, offers to switch account, and preselects nothing', async () => {
      open(`?decide=approve&t=${TOKEN}`);
      const fetch = mockFetch(detailRoutes({ 'POST /api/forms/submissions/s1/review/link': { data: { state: 'wrong_person', for: 'b•••@example.com' } } }));
      renderInWorkspace(<SubmissionDetail sid="s1" />, form);
      expect(await screen.findByText('This link was sent to b•••@example.com. You are signed in as someone else, so nothing was decided.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Switch account' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Confirm/ })).toBeNull();
      expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/review')).toBe(false);
    });

    it('explains an expired link and a review that is already decided, with nothing to confirm', async () => {
      for (const [check, text] of [
        [{ state: 'expired' }, /This link has expired/],
        [{ state: 'decided', decision: 'approve', by: 'boss@example.com' }, /already decided \(approve\) by boss@example.com/],
      ] as const) {
        open(`?decide=approve&t=${TOKEN}`);
        mockFetch(detailRoutes({ 'POST /api/forms/submissions/s1/review/link': { data: check } }));
        const view = renderInWorkspace(<SubmissionDetail sid="s1" />, form);
        expect(await screen.findByText(text)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Confirm/ })).toBeNull();
        view.unmount();
      }
    });

    it('a malformed link is not sent anywhere', async () => {
      open('?decide=approve&t=not-a-token');
      const fetch = mockFetch(detailRoutes());
      renderInWorkspace(<SubmissionDetail sid="s1" />, form);
      await screen.findByText(/waiting for review/i);
      expect(fetch.mock.calls.some((c) => String(c[0]).endsWith('/review/link'))).toBe(false);
    });
  });

  it('says when a response has been sent back to its respondent', async () => {
    mockFetch(detailRoutes({ 'GET /api/forms/submissions/s1': { data: { ...row('s1', { status: 'in_review' }), review: { waiting: 'changes', step: 'review-1', round: 2, requested_at: '2026-12-16T12:00:00Z', requested_by: 'boss@example.com', comment: 'Add the venue' } } } }));
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    expect(await screen.findByText('Sent back to the respondent')).toBeTruthy();
    expect(screen.getByText('Add the venue')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Outcomes' })).toBeNull();
  });

  it('adds notes, changes status and resends notifications', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetch = mockFetch(detailRoutes({ 'POST /api/forms/submissions/s1/notes': { data: { id: 'n1' } }, 'POST /api/forms/submissions/s1/rerun': { data: {} } }));
    renderInWorkspace(<SubmissionDetail sid="s1" />, form);
    await screen.findByText('How many guests?');
    fireEvent.change(screen.getByLabelText('Add a note'), { target: { value: 'Called back @boss@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /add note/i }));
    expect(screen.getByText('Called back @boss@example.com')).toBeTruthy();
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/notes')).toBe(true));
    expect(bodyOf(fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/notes')!)).toEqual({ body: 'Called back @boss@example.com' });

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'done' } });
    await waitFor(() => expect(fetch.mock.calls.some((c) => (c[1] as RequestInit)?.body === '{"status":"done"}')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: /resend notifications/i }));
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/submissions/s1/rerun')).toBe(true));
    expect(bodyOf(fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/submissions/s1/rerun')!)).toEqual({ from_step: 'notify-1' });
  });
});
