/**
 * Spec 076 in the page editor: a stale save is refused and reviewed, never overwritten in silence; who else is
 * here is shown; an editor someone else is using is read-only until taken over.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useParams: () => ({ pageType: '*', slug: 'about' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <textarea aria-label="Body text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />,
}));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';
import { ViewerAccessProvider } from '@/lib/viewer-access';

interface World {
  /** What is saved: its version and text */
  version: number;
  content: string;
  savedBy: string;
  /** Who the presence routes say is here */
  lockedBy: string | null;
  presenceStatus: number;
  saves: Array<Record<string, unknown>>;
  calls: string[];
  /** Sends an event on the open stream */
  emit: (event: string, data: unknown) => void;
}

function world(start: Partial<World> = {}): World {
  const encoder = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | null = null;
  const w: World = { version: 3, content: '<p>Saved text</p>', savedBy: 'ada@example.com', lockedBy: null, presenceStatus: 200, saves: [], calls: [], emit: (event, data) => stream?.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)), ...start };
  const state = () => ({
    present: [{ who: { type: 'person', name: 'me@example.com' }, you: true, editing: !w.lockedBy, since: '2026-12-19T00:00:00Z' }, ...(w.lockedBy ? [{ who: { type: 'person', name: w.lockedBy }, you: false, editing: true, since: '2026-12-19T00:00:00Z' }] : [])],
    lock: w.lockedBy ? { who: { type: 'person', name: w.lockedBy }, you: false, since: '2026-12-19T00:00:00Z' } : { who: { type: 'person', name: 'me@example.com' }, you: true, since: '2026-12-19T00:00:00Z' },
    heartbeat_seconds: 10,
    ttl_seconds: 30,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      const method = init?.method ?? 'GET';
      w.calls.push(`${method} ${decodeURIComponent(url.pathname)}`);
      if (url.pathname.endsWith('/pages/*/about/') && method === 'GET') {
        return Response.json({ data: { slug: 'about', name: 'About', page_type: null, status: 'draft', updated: '2026-12-19T00:00:00Z', published: null, fields: { title: 'About', content: w.content }, version: w.version, version_saved_by: { type: 'person', name: w.savedBy } } });
      }
      if (url.pathname.endsWith('/pages/*/about/') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { base_version?: number; fields?: { content?: string } };
        w.saves.push(body);
        if (body.base_version !== w.version) {
          return Response.json({ status: 409, code: 'STALE_DRAFT', message: 'stale', details: { locale: 'en', base_version: body.base_version, current_version: w.version, saved_at: '2026-12-19T14:02:00Z', saved_by: { type: 'person', name: w.savedBy }, changed_fields: ['content'] } }, { status: 409 });
        }
        w.version += 1;
        if (body.fields?.content !== undefined) w.content = body.fields.content;
        return Response.json({ status: 'accepted', version: w.version }, { status: 202 });
      }
      if (url.pathname.endsWith('/admin/content-items/')) return Response.json({ data: [{ id: 'pg1' }] });
      if (url.pathname.endsWith('/presence/stream/')) {
        if (w.presenceStatus !== 200) return Response.json({ code: 'PRESENCE_UNAVAILABLE' }, { status: w.presenceStatus });
        return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (url.pathname.endsWith('/presence/take-over/')) {
        w.lockedBy = null;
        return Response.json({ data: state() });
      }
      if (url.pathname.endsWith('/presence/')) {
        if (w.presenceStatus !== 200) return Response.json({ code: 'PRESENCE_UNAVAILABLE', message: 'unavailable' }, { status: w.presenceStatus });
        return method === 'DELETE' ? Response.json({ left: true }) : Response.json({ data: state() });
      }
      return Response.json({ data: [] });
    })
  );
  return w;
}

const open = async (role = 'EDITOR') => {
  render(
    <ViewerAccessProvider value={{ role }}>
      <PageEditorPage />
    </ViewerAccessProvider>
  );
  await screen.findByRole('heading', { name: 'About' });
};
const type = (text: string) => fireEvent.change(screen.getByLabelText('Body text'), { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

describe('the page editor and other people (spec 076)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('every save names the version it started from, and the next one names the version it made', async () => {
    const w = world();
    await open();
    type('<p>Mine</p>');
    save();
    await waitFor(() => expect(w.saves).toHaveLength(1));
    expect(w.saves[0]).toMatchObject({ base_version: 3, status: 'draft', fields: { content: '<p>Mine</p>' } });
    type('<p>Mine, again</p>');
    save();
    await waitFor(() => expect(w.saves).toHaveLength(2));
    expect(w.saves[1]).toMatchObject({ base_version: 4 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a save over someone else\'s newer version is refused: the differences are shown, and "Keep mine" saves on top of theirs', async () => {
    const w = world();
    await open();
    // Ada saves while this editor is open
    w.version = 4;
    w.content = '<p>Ada wrote this</p>';
    type('<p>I wrote this</p>');
    save();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/ada@example\.com saved this page at .* while you were editing/)).toBeTruthy();
    const differences = await within(dialog).findByTestId('stale-differences');
    await waitFor(() => expect(differences.textContent).toContain('Ada wrote this'));
    expect(differences.textContent).toContain('I wrote this');
    // Nothing was written, and nothing is while the choice is open
    expect(w.content).toBe('<p>Ada wrote this</p>');
    expect(w.saves).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(w.saves).toHaveLength(2));
    expect(w.saves[1]).toMatchObject({ base_version: 4, fields: { content: '<p>I wrote this</p>' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(w.content).toBe('<p>I wrote this</p>');
    expect(w.version).toBe(5);
  });

  it('"Use theirs" loads the saved version and drops mine; closing the dialog keeps mine in the editor, unsaved', async () => {
    const w = world();
    await open();
    w.version = 4;
    w.content = '<p>Ada wrote this</p>';
    type('<p>I wrote this</p>');
    save();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Still mine, still unsaved, and it says so; Save does nothing until a choice is made
    expect((screen.getByLabelText('Body text') as HTMLTextAreaElement).value).toBe('<p>I wrote this</p>');
    expect(screen.getByTestId('stale-waiting').textContent).toMatch(/Nothing is saved until you choose/);
    expect((screen.getByRole('button', { name: /^Save$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Review the differences' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Use theirs' }));
    await waitFor(() => expect((screen.getByLabelText('Body text') as HTMLTextAreaElement).value).toBe('<p>Ada wrote this</p>'));
    expect(screen.queryByTestId('stale-waiting')).toBeNull();
    expect(w.saves).toHaveLength(1);
    // And saving goes on from their version
    type('<p>On top of Ada</p>');
    save();
    await waitFor(() => expect(w.saves).toHaveLength(2));
    expect(w.saves[1]).toMatchObject({ base_version: 4 });
  });

  it('loading the newest while a choice is waiting ends the wait', async () => {
    const w = world();
    await open();
    await waitFor(() => expect(w.calls).toContain('GET /api/cms/content/page/pg1/presence/stream/'));
    w.version = 4;
    w.content = '<p>Ada wrote this</p>';
    type('<p>I wrote this</p>');
    save();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
    await act(async () => w.emit('saved', { version: 4, locale: 'en', saved_by: { type: 'person', name: 'ada@example.com' } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load the newest' }));
    await waitFor(() => expect((screen.getByLabelText('Body text') as HTMLTextAreaElement).value).toBe('<p>Ada wrote this</p>'));
    await waitFor(() => expect(screen.queryByTestId('stale-waiting')).toBeNull());
    expect((screen.getByRole('button', { name: /^Save$/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('publishing over a newer version is refused the same way, and the editor stays', async () => {
    const w = world();
    await open();
    w.version = 4;
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(w.saves[0]).toMatchObject({ status: 'published', base_version: 3 });
    expect(screen.queryByText('Failed to publish page.')).toBeNull();
    expect(screen.getByText('About', { selector: 'h1' })).toBeTruthy();
  });

  it('someone else is editing: read-only, with their name; an Editor can take over, a Viewer cannot', async () => {
    const w = world({ lockedBy: 'ada@example.com' });
    await open();
    const banner = await screen.findByTestId('editing-banner');
    expect(banner.textContent).toMatch(/ada@example\.com is editing this page\. You are reading it/);
    expect((screen.getByTestId('editor-fields') as HTMLFieldSetElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /^Save$/ }) as HTMLButtonElement).disabled).toBe(true);
    // Reading is not stopped: the SEO tab still opens
    expect((screen.getByRole('tab', { name: 'SEO' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByLabelText('Body text').closest('fieldset')!.disabled).toBe(true);
    fireEvent.click(within(banner).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(w.calls).toContain('POST /api/cms/content/page/pg1/presence/take-over/'));
    await waitFor(() => expect((screen.getByTestId('editor-fields') as HTMLFieldSetElement).disabled).toBe(false));
    expect(screen.queryByText(/is editing this page/)).toBeNull();
  });

  it('a Viewer sees who is editing and no way to take over', async () => {
    world({ lockedBy: 'ada@example.com' });
    await open('VIEWER');
    const banner = await screen.findByTestId('editing-banner');
    expect(banner.textContent).toMatch(/ada@example\.com is editing/);
    expect(within(banner).queryByRole('button', { name: 'Take over' })).toBeNull();
  });

  it('is told on the stream when someone saves, and when the lock is taken from it', async () => {
    const w = world();
    await open();
    await waitFor(() => expect(w.calls).toContain('GET /api/cms/content/page/pg1/presence/stream/'));
    // My own save coming back is not news
    await act(async () => w.emit('saved', { version: 3, locale: 'en', saved_by: { type: 'person', name: 'me@example.com' } }));
    expect(screen.queryByText(/saved a newer version/)).toBeNull();
    w.version = 4;
    w.content = '<p>Ada wrote this</p>';
    await act(async () => w.emit('saved', { version: 4, locale: 'en', saved_by: { type: 'person', name: 'ada@example.com' } }));
    expect(await screen.findByText(/ada@example\.com saved a newer version of this page/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load the newest' }));
    await waitFor(() => expect((screen.getByLabelText('Body text') as HTMLTextAreaElement).value).toBe('<p>Ada wrote this</p>'));
    await waitFor(() => expect(screen.queryByText(/saved a newer version/)).toBeNull());

    w.lockedBy = 'grace@example.com';
    await act(async () => {
      w.emit('lock', { by: { type: 'person', name: 'grace@example.com' }, from: { type: 'person', name: 'me@example.com' }, you_lost_it: true });
      w.emit('state', { present: [], lock: { who: { type: 'person', name: 'grace@example.com' }, you: false, since: '' }, heartbeat_seconds: 10, ttl_seconds: 30 });
    });
    await waitFor(() => expect(screen.getByTestId('editing-banner').textContent).toMatch(/grace@example\.com is editing this page/));
    expect((screen.getByTestId('editor-fields') as HTMLFieldSetElement).disabled).toBe(true);
  });

  it('without presence the editor works, and a stale save is still refused', async () => {
    const w = world({ presenceStatus: 503 });
    await open();
    await waitFor(() => expect(w.calls).toContain('POST /api/cms/content/page/pg1/presence/'));
    expect(screen.queryByTestId('editing-banner')).toBeNull();
    expect((screen.getByTestId('editor-fields') as HTMLFieldSetElement).disabled).toBe(false);
    type('<p>Mine</p>');
    save();
    await waitFor(() => expect(w.saves).toHaveLength(1));
    w.version = 9;
    type('<p>Mine again</p>');
    save();
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});
