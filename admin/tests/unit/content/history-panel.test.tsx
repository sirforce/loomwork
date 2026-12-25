import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ContentHistory } from '@/components/content/history-panel';
import type { FieldDefinition } from '@/lib/cms-api';
import type { Version } from '@/lib/content-history';

const fields: FieldDefinition[] = [
  { key: 'title', name: 'Title', type: 'short_text' },
  { key: 'body', name: 'Body', type: 'wysiwyg' },
  { key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'name', name: 'Name', type: 'short_text' }] },
];
const v = (n: number, over: Partial<Version> = {}): Version => ({ version_number: n, status: 'draft', is_draft: true, live: false, saved_by: { type: 'person', name: 'ada@example.com' }, locale: 'en', change_summary: `Updated body`, changed_fields: ['body'], created_at: `2026-03-0${n}T10:00:00Z`, ...over });
// Version 0 does not exist in a real history; page two of the list uses a low number that is not 1
const OLDER = [v(4, { created_at: '2026-02-01T10:00:00Z' })];
const THREE = [v(7), v(5, { status: 'published', is_draft: false, live: true, saved_by: { type: 'api_key', name: 'cms_write_ab' }, change_summary: 'Restored from version 2' }), v(3, { status: 'superseded', is_draft: false, saved_by: null, changed_fields: ['body', 'old_key'] })];

interface Options {
  versions?: Version[];
  pages?: number;
  restore?: () => Response;
  list?: () => Response;
  older?: () => Response | never;
  compare?: (from: number, to: number) => Response | null;
  props?: Partial<Parameters<typeof ContentHistory>[0]>;
}
function setup({ versions = THREE, pages = 1, restore, list, older, compare, props }: Options = {}) {
  const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      const path = `${decodeURIComponent(url.pathname)}${url.search}`;
      calls.push({ method: init?.method ?? 'GET', path, ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}) });
      if (url.pathname.endsWith('/admin/content-items/')) return Response.json({ data: [{ id: 'pg1' }] });
      if (url.pathname.endsWith('/restore/')) return restore ? restore() : Response.json({ status: 'accepted', new_version_number: 8, version: 8 }, { status: 202 });
      if (url.pathname.endsWith('/compare/')) {
        const own = compare?.(Number(url.searchParams.get('from')), Number(url.searchParams.get('to')));
        if (own) return own;
        return Response.json({ data: { from_version: Number(url.searchParams.get('from')), to_version: Number(url.searchParams.get('to')), summary: { added: 0, modified: 2, removed: 1 }, changes: [
          { field: 'body', type: 'modified', from: '<p>Old words</p><p>Same</p>', to: '<p>New words</p><p>Same</p>' },
          { field: 'old_key', type: 'removed', from: 'kept', to: null },
          { field: 'stops', type: 'modified', from: [{ name: 'Harbour' }], to: [{ name: 'Harbour' }, { name: 'Summit' }] },
        ] } });
      }
      if (/\/versions\/\d+\/$/.test(url.pathname)) return Response.json({ data: { ...versions.find((x) => url.pathname.endsWith(`/${x.version_number}/`))!, data: { title: 'Fjord walk', body: '<p>Old words</p>', stops: [{ name: 'Harbour' }], old_key: 'kept' }, seo: { title: 'For search' } } });
      if (list) return list();
      const page = Number(url.searchParams.get('page') ?? '1');
      if (page > 1 && older) return older();
      return Response.json({ data: page === 1 ? versions : OLDER, meta: { count: versions.length + (pages > 1 ? OLDER.length : 0), current_page: page, total_pages: pages } });
    })
  );
  const onRestored = vi.fn();
  render(<ContentHistory item={{ type: 'page', pageType: 'tour', slug: 'fjord' }} what="page" schema={{ fields }} canRestore itemStatus="published" environment={{ name: 'Development', type: 'DEVELOPMENT' }} blockedBy={null} onRestored={onRestored} {...props} />);
  return { calls, onRestored };
}
const rows = async () => within(await screen.findByRole('list', { name: 'Versions, newest first' })).getAllByRole('listitem');

describe('ContentHistory', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists every version: its number, what it is to the site, who saved it and when, and what changed by label', async () => {
    setup();
    const [newest, live, first] = await rows();
    expect(newest!.textContent).toMatch(/Version 7/);
    expect(within(newest!).getByText('Newest')).toBeTruthy();
    expect(within(newest!).getByText('Draft')).toBeTruthy();
    expect(newest!.textContent).toMatch(/ada@example\.com/);
    // What changed is against the version under it, by the fields' labels
    expect(newest!.textContent).toMatch(/Changed from version 5: Body/);
    expect(newest!.textContent).not.toMatch(/Updated body/);
    expect(within(live!).getByText('On the site')).toBeTruthy();
    expect(live!.textContent).toMatch(/API key cms_write_ab/);
    // How a version came about is its summary; what it is to the site is its badge, and nothing more
    expect(live!.textContent).toMatch(/Restored from version 2/);
    expect(live!.textContent).not.toMatch(/, restored/);
    expect(within(first!).getByText('Was on the site')).toBeTruthy();
    // (The version under the last one is not loaded: no number is guessed)
    expect(first!.textContent).toMatch(/Changed: Body, Old key/);
    // The time is a time element, to the minute when no other version shares it
    expect(newest!.querySelector('time')!.getAttribute('datetime')).toBe('2026-03-07T10:00:00Z');
    expect(newest!.querySelector('time')!.textContent).not.toMatch(/:00:00/);
    // A badge is not a block inside a paragraph
    expect(newest!.querySelector('p div')).toBeNull();
    // The newest is what the editor shows: nothing to compare it with or to restore
    expect(within(newest!).queryByRole('button', { name: /Restore/ })).toBeNull();
    expect(within(newest!).queryByRole('button', { name: /Compare/ })).toBeNull();
    expect(within(newest!).getByRole('button', { name: 'View version 7' })).toBeTruthy();
    expect(within(first!).getByRole('button', { name: 'Compare version 3 with the newest one' })).toBeTruthy();
    expect(within(first!).getByRole('button', { name: 'Restore version 3' })).toBeTruthy();
  });

  it('one version: says that this is all there is, and offers nothing to compare or restore', async () => {
    setup({ versions: [v(1)] });
    expect(await rows()).toHaveLength(1);
    expect(screen.getByTestId('history-single').textContent).toMatch(/This is the only version/);
    expect(screen.queryByRole('button', { name: /Restore|Compare/ })).toBeNull();
  });

  it('no version at all, and a list that cannot be read: says so, and can be asked again', async () => {
    setup({ versions: [] });
    expect((await screen.findByTestId('history-empty')).textContent).toMatch(/No versions yet/);
    cleanup();
    let fail = true;
    setup({ list: () => (fail ? Response.json({ message: 'The content API did not answer.' }, { status: 502 }) : Response.json({ data: THREE, meta: { count: 3, current_page: 1, total_pages: 1 } })) });
    expect((await screen.findByRole('alert')).textContent).toMatch(/did not answer/);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await rows()).toHaveLength(3);
  });

  it('older versions are asked for a page at a time', async () => {
    const { calls } = setup({ pages: 2 });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Show older versions' }));
    await waitFor(async () => expect(await rows()).toHaveLength(4));
    expect(calls.some((c) => c.path.includes('page=2'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show older versions' })).toBeNull();
  });

  it('View shows a version field by field, in words, and takes the keyboard', async () => {
    setup();
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'View version 3' }));
    const shown = await screen.findByRole('region', { name: 'Version 3' });
    await waitFor(() => expect(shown.textContent).toMatch(/Fjord walk/));
    expect(shown.textContent).toMatch(/Old words/);
    expect(shown.textContent).toMatch(/Stop 1: Harbour/);
    expect(shown.textContent).toMatch(/SEO title/);
    expect(shown.textContent).toMatch(/Old key \(no longer in the content model\)/);
    expect(shown.textContent).not.toMatch(/[{}]|<p>/);
    await waitFor(() => expect(document.activeElement).toBe(shown));
    // It can be restored from here, under the same rules as from the list
    expect(within(shown).getByRole('button', { name: 'Restore version 3' }).textContent).toBe('Restore this version');
    // Opening the comparison closes it: one panel at a time
    fireEvent.click(screen.getByRole('button', { name: 'Compare version 5 with the newest one' }));
    expect(await screen.findByRole('region', { name: 'Comparison' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Version 3' })).toBeNull();
    // Closing gives the keyboard back to the button that opened the first panel
    fireEvent.click(within(screen.getByRole('region', { name: 'Comparison' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Comparison' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'View version 3' })));
  });

  it('Compare shows what differs between any two versions, side by side, with what is on one side only marked', async () => {
    const { calls } = setup();
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Compare version 3 with the newest one' }));
    const comparison = await screen.findByRole('region', { name: 'Comparison' });
    const summary = within(comparison).getByRole('status');
    await waitFor(() => expect(summary.textContent).toBe('3 fields differ: Body, Stops, Old key (no longer in the content model)'));
    // Only that sentence is announced: the fields themselves are not inside a live region, and no alert is
    expect(summary.querySelector('ul, li, [role="alert"]')).toBeNull();
    expect(comparison.querySelector('[aria-live] ul, [role="status"] ul')).toBeNull();
    // The older version is on the left, and both say which they are
    expect(comparison.textContent).toMatch(/Version 3 \(older\)/);
    expect(comparison.textContent).toMatch(/Version 7 \(newer\)/);
    // The versions to choose from say what they are
    expect(within(comparison).getByLabelText('From').querySelector('option[value="5"]')!.textContent).toMatch(/^Version 5 · on the site · /);
    expect(within(comparison).getByLabelText('From').querySelector('option[value="3"]')!.textContent).toMatch(/^Version 3 · was on the site · /);
    expect(calls.some((c) => c.path.endsWith('/versions/compare/?from=3&to=7'))).toBe(true);
    expect([...comparison.querySelectorAll('del')].map((e) => e.textContent)).toEqual(['Old words', 'kept']);
    expect([...comparison.querySelectorAll('ins')].map((e) => e.textContent)).toEqual(['New words', 'Stop 2: Summit', 'Name: Summit', '(empty)']);
    // Not by colour alone: a sign that is seen, a word that is heard
    const removed = comparison.querySelector('[data-change="removed"]')!;
    expect(removed.querySelector('[aria-hidden="true"]')!.textContent).toBe('−');
    expect(removed.querySelector('.sr-only')!.textContent).toBe('Removed: ');
    expect(removed.className).toMatch(/border-l-4/);
    const added = comparison.querySelector('[data-change="added"]')!;
    expect(added.querySelector('[aria-hidden="true"]')!.textContent).toBe('+');
    expect(added.querySelector('.sr-only')!.textContent).toBe('Added: ');
    // Within a line that changed, the words that differ stand out
    expect(removed.querySelector('strong')!.textContent).toBe('Old');
    expect(added.querySelector('strong')!.textContent).toBe('New');
    // The older side can be restored from here
    expect(within(comparison).getByRole('button', { name: 'Restore version 3' })).toBeTruthy();
    expect(comparison.textContent).not.toMatch(/[{}]|<p>/);
    // Any two: the other side is chosen
    fireEvent.change(within(comparison).getByLabelText('To'), { target: { value: '5' } });
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/versions/compare/?from=3&to=5'))).toBe(true));
    // The same on both sides is not asked of the API
    fireEvent.change(within(comparison).getByLabelText('To'), { target: { value: '3' } });
    expect(await within(comparison).findByText('Choose two different versions.')).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('from=3&to=3'))).toBe(false);
    // Chosen the other way round, the older is still on the left and asked for first
    fireEvent.change(within(comparison).getByLabelText('From'), { target: { value: '7' } });
    fireEvent.change(within(comparison).getByLabelText('To'), { target: { value: '5' } });
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/versions/compare/?from=5&to=7'))).toBe(true));
    expect(calls.some((c) => c.path.includes('from=7'))).toBe(false);
    await waitFor(() => expect(comparison.textContent).toMatch(/Version 5 \(older\)/));
  });

  it('Restore: a draft unless publishing is chosen; says what each does; sends what the list showed as its base', async () => {
    const { calls, onRestored } = setup();
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Restore version 3' })).toBeTruthy();
    const draft = within(dialog).getByRole('radio', { name: /Restore as a draft/ }) as HTMLInputElement;
    expect(draft.checked).toBe(true);
    expect(dialog.textContent).toMatch(/The site stays as it is/);
    await waitFor(() => expect(dialog.textContent).toMatch(/Fields that change: Body, Stops/));
    // In Development nothing is ticked
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore as a draft' }));
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith({ restored: 3, version: 8, as: 'draft' }));
    expect(calls.find((c) => c.method === 'POST')).toEqual({ method: 'POST', path: '/api/cms/content/page/pg1/versions/3/restore/', body: { restore_as: 'draft', base_version: 7 } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Restore and publish outside Development: says the site changes, and needs the tick', async () => {
    const { calls, onRestored } = setup({ props: { environment: { name: 'Production', type: 'PRODUCTION' } } });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    // A draft needs no tick, here either
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Restore and publish/ }));
    expect(dialog.textContent).toMatch(/The site changes straight away/);
    // Compared with what is on the site now (version 5), not with the draft
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/versions/compare/?from=5&to=3'))).toBe(true));
    const go = within(dialog).getByRole('button', { name: 'Restore and publish' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    // Why it is off is said, and tied to it
    const hint = within(dialog).getByTestId('restore-tick-hint');
    expect(hint.textContent).toMatch(/Tick the box above to confirm: this publishes to Production\./);
    expect(go.getAttribute('aria-describedby')).toBe(hint.id);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Publish to Production now/ }));
    expect(go.disabled).toBe(false);
    expect(within(dialog).queryByTestId('restore-tick-hint')).toBeNull();
    fireEvent.click(go);
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith({ restored: 3, version: 8, as: 'published' }));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ restore_as: 'published', base_version: 7 });
  });

  it('a newer version saved meanwhile: nothing is restored, the dialog says who, and the list is read again', async () => {
    const { calls, onRestored } = setup({ restore: () => Response.json({ code: 'STALE_DRAFT', message: 'ben@example.com saved a newer version while you were editing. Nothing was saved. Review the differences, then save again.', details: { current_version: 4, saved_by: { name: 'ben@example.com' } } }, { status: 409 }) });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore as a draft' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/ben@example\.com saved a newer version while this was open\. Nothing was restored\./);
    expect(onRestored).not.toHaveBeenCalled();
    const before = calls.filter((c) => c.path.includes('page=1')).length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show the newest versions' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(calls.filter((c) => c.path.includes('page=1')).length).toBe(before + 1));
  });

  it('a restore the API refuses says why, with what is wrong field by field', async () => {
    setup({ restore: () => Response.json({ code: 'CONTENT_INVALID', message: 'Not published: this page does not fit its type.', details: { problems: [{ path: 'body', message: 'Body is needed before the page is published.' }] } }, { status: 422 }) });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Restore and publish/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore and publish' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/does not fit its type/);
    expect(alert.textContent).toMatch(/Body is needed before the page is published/);
  });

  it('a Viewer looks and cannot restore; an Editor who cannot just now is told why', async () => {
    setup({ props: { canRestore: false } });
    await rows();
    expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Compare version 3 with the newest one' })).toBeTruthy();
    expect(screen.getByText(/Editors can restore a version/)).toBeTruthy();
    cleanup();
    const why = 'Your changes are still being saved. You can restore a version as soon as they are saved.';
    setup({ props: { blockedBy: why } });
    await rows();
    // Off, and still reachable with the keyboard: it says why, and pressing it goes to the reason
    const off = screen.getByRole('button', { name: 'Restore version 3' }) as HTMLButtonElement;
    expect(off.disabled).toBe(false);
    expect(off.getAttribute('aria-disabled')).toBe('true');
    const reason = screen.getByTestId('history-blocked');
    expect(reason.textContent).toBe(why);
    expect(reason.getAttribute('role')).toBe('status');
    expect(off.getAttribute('aria-describedby')).toBe(reason.id);
    fireEvent.click(off);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(reason);
  });

  it('an item that is not live: publishing says it goes on the site, compared with the newest version', async () => {
    const { calls } = setup({ versions: [v(3), v(2)], props: { itemStatus: 'draft' } });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 2' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/becomes the newest draft/);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Restore and publish/ }));
    expect(dialog.textContent).toMatch(/This page is not on the site yet\. Publishing puts version 2 there/);
    expect(calls.filter((c) => c.path.includes('/compare/')).every((c) => c.path.endsWith('from=3&to=2'))).toBe(true);
  });

  it('versions saved in the same minute are told apart by their seconds, in the list and where one is chosen', async () => {
    setup({ versions: [v(7, { created_at: '2026-03-07T10:00:50Z' }), v(5, { created_at: '2026-03-07T10:00:07Z', is_draft: true, status: 'draft' }), v(3, { created_at: '2026-03-07T09:58:00Z' })] });
    const [newest, second, third] = await rows();
    expect(newest!.querySelector('time')!.textContent).toMatch(/:\d{2}:50/);
    expect(second!.querySelector('time')!.textContent).toMatch(/:\d{2}:07/);
    expect(third!.querySelector('time')!.textContent).not.toMatch(/:\d{2}:\d{2}/);
    // Only the newest is "the draft"; the ones under it are earlier drafts
    expect(within(newest!).getByText('Draft')).toBeTruthy();
    expect(within(second!).getByText('Earlier draft')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Compare version 5 with the newest one' }));
    const comparison = await screen.findByRole('region', { name: 'Comparison' });
    expect(within(comparison).getByLabelText('To').querySelector('option[value="7"]')!.textContent).toMatch(/^Version 7 · draft · .*:50/);
    expect(within(comparison).getByLabelText('To').querySelector('option[value="5"]')!.textContent).toMatch(/^Version 5 · earlier draft · .*:07/);
  });

  it('the first version says that it is, and nothing about what it changed', async () => {
    setup({ versions: [v(2), v(1, { change_summary: 'Initial version', changed_fields: ['title', 'body', 'stops'] })] });
    const [, first] = await rows();
    expect(first!.textContent).toMatch(/First version/);
    expect(first!.textContent).not.toMatch(/Changed|Initial version/);
  });

  it('the dialog says what happens to the draft in the editor, and what does not come back', async () => {
    setup();
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('restore-replaces').textContent).toBe('The draft you have now (version 7) is replaced in the editor. It stays in the history, and you can restore it.');
    expect(dialog.textContent).toMatch(/The SEO fields saved with version 3 come back with it\. The address \(slug\) and who may read it do not change\./);
    expect(dialog.textContent).not.toMatch(/ too\b|post’s author/);
    await waitFor(() => expect(within(dialog).getByTestId('restore-changes').textContent).toBe('Fields that change: Body, Stops, Old key (no longer in the content model)'));
    // Escape closes it, and the keyboard is back on the button that opened it
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Restore version 3' })));
    cleanup();
    // Nothing is replaced when the newest version is what is on the site; and a post says what a version leaves out
    setup({ versions: [v(5, { status: 'published', is_draft: false, live: true }), v(3, { status: 'superseded', is_draft: false })], props: { what: 'post' } });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const second = await screen.findByRole('dialog');
    expect(within(second).queryByTestId('restore-replaces')).toBeNull();
    expect(second.textContent).toMatch(/do not change\. A post’s author, categories and tags are not part of a version, and do not change either\./);
  });

  it('a restore that cannot reach the server, or is not allowed, says so, and can be tried again', async () => {
    let answer: () => Response = () => { throw new TypeError('Failed to fetch'); };
    const { onRestored } = setup({ restore: () => answer() });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 3' }));
    const dialog = await screen.findByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Restore as a draft' }) as HTMLButtonElement;
    fireEvent.click(go);
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Could not reach the server. Check your connection and try again.');
    expect(go.disabled).toBe(false);
    answer = () => Response.json({ error: 'Requires EDITOR role or higher' }, { status: 403 });
    fireEvent.click(go);
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe('You do not have permission to restore versions here. Ask an Admin.'));
    answer = () => Response.json({ status: 'accepted', new_version_number: 8 }, { status: 202 });
    fireEvent.click(go);
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
  });

  it('older versions: how many are shown of how many, busy while they load, and a failure said beside the button', async () => {
    let fail = true;
    setup({ pages: 2, older: () => { if (fail) throw new TypeError('Failed to fetch'); return Response.json({ data: [v(2, { created_at: '2026-02-01T10:00:00Z' })], meta: { count: 4, current_page: 2, total_pages: 2 } }); } });
    await rows();
    expect(screen.getByTestId('history-count').textContent).toBe('Showing 3 of 4');
    const button = screen.getByRole('button', { name: 'Show older versions' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((await screen.findByRole('alert')).textContent).toBe('Could not reach the server. Check your connection and try again.');
    // The list is still there, and the button to try again
    expect(await rows()).toHaveLength(3);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Show older versions' }));
    await waitFor(async () => expect(await rows()).toHaveLength(4));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('history-count').textContent).toBe('Showing 4 of 4');
  });

  it('a long value: what both versions have is folded, and a difference too far down to show is said', async () => {
    const many = (last: string) => Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i}</p>`).join('') + `<p>${last}</p>`;
    const far = (last: string) => Array.from({ length: 600 }, (_, i) => `<p>Line ${i}</p>`).join('') + `<p>${last}</p>`;
    setup({ compare: (from, to) => Response.json({ data: { from_version: from, to_version: to, summary: { added: 0, modified: 2, removed: 0 }, changes: [{ field: 'notes', type: 'modified', from: far('old'), to: far('new') }, { field: 'body', type: 'modified', from: many('old end'), to: many('new end') }] } }) });
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Compare version 3 with the newest one' }));
    const comparison = await screen.findByRole('region', { name: 'Comparison' });
    await waitFor(() => expect(within(comparison).getByRole('status').textContent).toMatch(/2 fields differ/));
    const folds = [...comparison.querySelectorAll('details summary')].map((e) => e.textContent);
    expect(folds).toContain('… 26 unchanged lines');
    // What is folded is there to be opened, and the lines around the difference are shown
    expect(comparison.textContent).toMatch(/Paragraph 29/);
    expect(comparison.querySelector('details')!.textContent).toMatch(/Paragraph 15/);
    expect([...comparison.querySelectorAll('ins')].map((e) => e.textContent)).toEqual(['new end']);
    expect(comparison.textContent).toMatch(/More differences are further down than can be shown\./);
  });

  it('references are named by the titles of what they point at, once those are read', async () => {
    const guide = { key: 'guide', name: 'Guide', type: 'reference' as const, reference_type: 'collection' as const, collection_key: 'guides' };
    const { calls } = setup({ props: { schema: { fields: [...fields, guide] } }, list: undefined });
    await rows();
    // (Nothing is asked for the list alone)
    expect(calls.some((c) => c.path.includes('/content/guides/'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'View version 3' }));
    await waitFor(() => expect(calls.some((c) => c.path.includes('/api/cms/content/guides/'))).toBe(true));
  });

  it('every control can be pressed on a phone: 44 pixels high', async () => {
    setup();
    await rows();
    for (const button of screen.getAllByRole('button')) expect(button.className, button.textContent ?? '').toMatch(/\b(h-11|min-h-11)\b/);
  });
});
