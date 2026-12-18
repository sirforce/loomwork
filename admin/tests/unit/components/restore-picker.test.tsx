import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RestorePicker } from '@/components/transfer/restore-picker';
import { backupContents, contentsQueryString, type ContentsQuery, type ContentsResult, type ImportReport, type PickableKind } from '@/lib/transfer-client';

const kinds: ContentsResult['kinds'] = [
  { kind: 'pages', total: 120, missing: 2, different: 1, same: 117 },
  { kind: 'posts', total: 40, missing: 0, different: 0, same: 40 },
  { kind: 'collection_items', total: 900, missing: 5, different: 0, same: 895 },
  { kind: 'media', total: 300, missing: 0, different: 0, same: 300 },
  { kind: 'forms', total: 3, missing: 0, different: 0, same: 3 },
];
const row = (kind: PickableKind, n: number, state: 'missing' | 'different' | 'same' = 'same') => ({ selector: `${kind}:${n}`, kind, title: `${kind} ${n}`, detail: `detail ${n}`, status: 'published', state });

/** A backup with far more items than a page shows */
function fakeLoad() {
  return vi.fn(async (query: ContentsQuery): Promise<ContentsResult> => {
    const kind = query.kind ?? 'pages';
    const total = query.state === 'missing' ? 2 : kinds.find((k) => k.kind === kind)!.total;
    if (query.selectorsOnly) return { kinds, items: [], selectors: Array.from({ length: total }, (_, i) => `${kind}:${i + 1}`), total, offset: 0, limit: 5000 };
    const offset = query.offset ?? 0;
    const items = Array.from({ length: Math.min(50, total - offset) }, (_, i) => row(kind, offset + i + 1, query.state ?? (i === 0 ? 'missing' : 'same')));
    return { kinds, items, total, offset, limit: 50 };
  });
}
const report = (dry: boolean): ImportReport => ({ dry_run: dry, mode: 'merge', created: { pages: 1 }, updated: { pages: 1 }, skipped: {}, deleted: {}, warnings: [], picked: 2 });

function open(load = fakeLoad(), restore = vi.fn(async (_items: string[], dryRun: boolean) => report(dryRun))) {
  const onClose = vi.fn();
  render(<RestorePicker open onClose={onClose} what="the backup of Monday" envName="Production" load={load} restore={restore} />);
  return { load, restore, onClose };
}

describe('RestorePicker (spec 064 §7.5)', () => {
  afterEach(cleanup);

  it('shows one page of one kind, with counts per kind of what is not the same as now', async () => {
    const { load } = open();
    expect(await screen.findByText('pages 1')).toBeTruthy();
    expect(load).toHaveBeenCalledWith({ kind: 'pages', offset: 0, limit: 50 });
    expect(screen.getAllByRole('checkbox', { name: /^Restore pages/ })).toHaveLength(50);
    const nav = screen.getByRole('navigation', { name: 'Kinds of content' });
    expect(within(nav).getByRole('button', { name: /Pages/ }).textContent).toContain('3 / 120');
    expect(within(nav).getByRole('button', { name: /Blog posts/ }).textContent).toContain('40');
    expect(screen.getByText('1 to 50 of 120')).toBeTruthy();
    expect(screen.getAllByText('Not here now').length).toBeGreaterThan(0);
  });

  it('keeps the selection across pages, kinds and filters', async () => {
    const { load } = open();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Restore pages 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Restore pages 51' }));
    expect(load).toHaveBeenLastCalledWith({ kind: 'pages', offset: 50, limit: 50 });

    fireEvent.click(screen.getByRole('button', { name: /Collection items/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Restore collection_items 1' }));
    expect(screen.getByTestId('picked-count').textContent).toContain('3 items selected');

    fireEvent.click(screen.getByRole('button', { name: /^Pages/ }));
    expect(((await screen.findByRole('checkbox', { name: 'Restore pages 1' })) as HTMLInputElement).getAttribute('aria-checked')).toBe('true');
  });

  it('filters by how items compare with now and searches on the server', async () => {
    const { load } = open();
    await screen.findByText('pages 1');
    fireEvent.click(screen.getByRole('button', { name: 'Not here now' }));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ kind: 'pages', state: 'missing', offset: 0, limit: 50 }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pricing' } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ kind: 'pages', q: 'pricing', state: 'missing', offset: 0, limit: 50 }));
  });

  it('selects everything that matches without loading it all', async () => {
    const { load } = open();
    await screen.findByText('pages 1');
    fireEvent.click(screen.getByRole('button', { name: 'Select all 120 that match' }));
    await waitFor(() => expect(screen.getByTestId('picked-count').textContent).toContain('120 items selected'));
    expect(load).toHaveBeenCalledWith({ kind: 'pages', selectorsOnly: true });
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByTestId('picked-count').textContent).toContain('0 items selected');
  });

  it('restores only after a preview of exactly what is selected', async () => {
    const { restore } = open();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Restore pages 1' }));
    const go = screen.getByRole('button', { name: /^Restore 1 item$/ }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith(['pages:1'], true));
    expect((await screen.findByTestId('picker-report')).textContent).toContain('Preview: nothing has been changed yet');

    // Changing the selection needs a new preview
    fireEvent.click(screen.getByRole('checkbox', { name: 'Restore pages 2' }));
    expect((screen.getByRole('button', { name: /^Restore 2 items$/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    await waitFor(() => expect(restore).toHaveBeenLastCalledWith(['pages:1', 'pages:2'], true));
    await waitFor(() => expect((screen.getByRole('button', { name: /^Restore 2 items$/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /^Restore 2 items$/ }));
    await waitFor(() => expect(restore).toHaveBeenLastCalledWith(['pages:1', 'pages:2'], false));
    expect((await screen.findByTestId('picker-report')).textContent).toContain('Done.');
    expect(screen.getByTestId('picked-count').textContent).toContain('0 items selected');
  });

  it('says nothing is deleted', async () => {
    open();
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Nothing is deleted/);
  });
});

describe('browsing a backup through the client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the server for one filtered page', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ data: { kinds: [], items: [], total: 0, offset: 0, limit: 50 } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await backupContents('b 1', { kind: 'posts', q: ' cold brew ', state: 'different', offset: 50, limit: 50 });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/cms/admin/backups/b%201/contents/?kind=posts&q=cold+brew&state=different&offset=50&limit=50');
    expect(contentsQueryString({ kind: 'pages', selectorsOnly: true })).toBe('?kind=pages&selectors_only=true');
    expect(contentsQueryString({})).toBe('');
  });
});
