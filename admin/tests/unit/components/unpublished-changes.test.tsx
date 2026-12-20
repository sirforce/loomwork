import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnpublishedBadge, UnpublishedChanges } from '@/components/content/unpublished-changes';

const labels = [{ key: 'title', label: 'Title' }, { key: 'related_guides', label: 'Related guides' }, { key: 'tips', label: 'Tips' }];
const live = { title: 'Batch brewer', related_guides: ['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/cold-brew/'], tips: '<p>Use 60 g per litre.</p>' };

function setup(mine: Record<string, unknown>, discardStatus = 200) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      calls.push(`${init?.method ?? 'GET'} ${decodeURIComponent(url.pathname)}`);
      if (url.pathname.endsWith('/admin/content-items/')) return Response.json({ data: [{ id: 'pg1' }] });
      if (url.pathname.endsWith('/draft/discard/')) return discardStatus === 200 ? Response.json({ data: { discarded: [{ locale: 'en', version: 3 }] } }) : Response.json({ code: 'NO_DRAFT', message: 'There is no unpublished draft to discard: what is live is the newest version.' }, { status: discardStatus });
      return Response.json({ data: [] });
    })
  );
  const onDiscarded = vi.fn();
  render(<UnpublishedChanges item={{ type: 'page', pageType: 'brew-guide', slug: 'batch-brewer' }} what="page" labels={labels} mine={mine} loadLive={async () => live} onDiscarded={onDiscarded} />);
  return { calls, onDiscarded };
}

describe('UnpublishedChanges', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says the page is live and the changes are not, and shows what differs from the site', async () => {
    setup({ ...live, related_guides: [] });
    const panel = screen.getByRole('region', { name: 'Unpublished changes' });
    expect(panel.textContent).toMatch(/This page is live, and your saved changes are not on the site yet/);
    await waitFor(() => expect(panel.textContent).toMatch(/1 field differs from what is live: Related guides/));
    expect(within(panel).getByText('On the site now').nextElementSibling!.textContent).toContain('/v2/pages/brew-guide/pour-over/');
    expect(within(panel).getByText('Your draft').nextElementSibling!.textContent).toBe('[]');
  });

  it('Discard asks first, then goes back to what is live', async () => {
    const { calls, onDiscarded } = setup({ ...live, tips: '<p>Changed</p>', title: 'Batch' });
    await screen.findByText(/2 fields differ from what is live: Title, Tips/);
    // Publishing is the editor's own button, at the top: there is one, not two
    expect(screen.queryByRole('button', { name: 'Publish changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes…' }));
    expect(screen.getByText(/Your draft is kept in the version history/)).toBeTruthy();
    expect(calls.some((c) => c.includes('/draft/discard/'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(onDiscarded).toHaveBeenCalledTimes(1));
    expect(calls).toContain('POST /api/cms/content/page/pg1/draft/discard/');
  });

  it('says what the server said when it refuses, and loads nothing', async () => {
    const { onDiscarded } = setup({ ...live, title: 'Batch' }, 409);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no unpublished draft to discard/);
    expect(onDiscarded).not.toHaveBeenCalled();
  });

  it('when only something outside the fields changed, says where to look', async () => {
    setup({ ...live });
    expect(await screen.findByText(/The change may be in the SEO tab/)).toBeTruthy();
  });

  it('the list badge shows only for an item with a draft waiting', () => {
    const { rerender } = render(<UnpublishedBadge waiting />);
    expect(screen.getByTestId('unpublished-badge').textContent).toBe('Unpublished changes');
    rerender(<UnpublishedBadge waiting={false} />);
    expect(screen.queryByTestId('unpublished-badge')).toBeNull();
  });
});
