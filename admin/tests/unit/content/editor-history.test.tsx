import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RestoredNotice, restoreBlockedBy, restoredWords } from '@/components/content/editor-history';
import { EditorTabs } from '@/components/seo/editor-tabs';
import type { EditorGuard } from '@/hooks/use-editor-guard';
import { canRestoreVersions } from '@/lib/viewer-access';

const guard = (over: { lockedBy?: { name: string } | null; stale?: boolean } = {}) => ({ presence: { lockedBy: over.lockedBy ?? null }, stale: over.stale ? { currentVersion: 4 } : null }) as unknown as EditorGuard;
const quiet = { what: 'page', saving: false, unsaved: false, failed: false };

describe('when an editor restores nothing just now (restoreBlockedBy)', () => {
  it('nothing in the way: restore is offered', () => {
    expect(restoreBlockedBy({ guard: guard(), ...quiet })).toBeNull();
  });
  it('someone else is editing: look, and take over first', () => {
    expect(restoreBlockedBy({ guard: guard({ lockedBy: { name: 'ada@example.com' } }), ...quiet })).toMatch(/^ada@example\.com is editing this page\..*take over editing first/);
  });
  it('a stale save waits for a choice, a failed save for another try, a running one for its end', () => {
    expect(restoreBlockedBy({ guard: guard({ stale: true }), ...quiet })).toMatch(/Choose what to keep/);
    expect(restoreBlockedBy({ guard: guard(), ...quiet, failed: true })).toMatch(/could not be saved/);
    const saving = 'Your changes are still being saved. You can restore a version as soon as they are saved.';
    expect(restoreBlockedBy({ guard: guard(), ...quiet, saving: true })).toBe(saving);
    expect(restoreBlockedBy({ guard: guard(), ...quiet, unsaved: true })).toBe(saving);
  });
});

describe('who is offered Restore (canRestoreVersions)', () => {
  it('Editors and above, super admins, never a Viewer or the demo visitor', () => {
    expect(['OWNER', 'ADMIN', 'EDITOR'].map((role) => canRestoreVersions({ role }))).toEqual([true, true, true]);
    expect(canRestoreVersions({ role: 'VIEWER' })).toBe(false);
    expect(canRestoreVersions({ role: 'VIEWER', isSuperAdmin: true })).toBe(true);
    expect(canRestoreVersions({ role: 'OWNER', isDemoVisitor: true })).toBe(false);
    // While the role is still loading the button shows; the proxy and the API decide
    expect(canRestoreVersions({})).toBe(true);
  });
});

describe('RestoredNotice', () => {
  afterEach(cleanup);
  it('says exactly what was done, for a draft and for a publish', () => {
    expect(restoredWords({ restored: 1, version: 4, as: 'draft' })).toBe('Version 1 is restored as a draft (version 4). It is in the Content tab now; the site has not changed.');
    expect(restoredWords({ restored: 1, version: 4, as: 'published' })).toBe('Version 1 is restored and published (version 4). It is on the site and in the Content tab now.');
  });

  it('is a live region that is there before it speaks, takes the keyboard once, and can be dismissed', async () => {
    const onDismiss = vi.fn();
    const restored = { restored: 2, version: 5, as: 'draft' as const };
    // As after the editor has read the item again: drawn anew, with the restore already known
    const { rerender, unmount } = render(<RestoredNotice restored={restored} onDismiss={onDismiss} />);
    const region = screen.getByRole('status');
    // There, and empty: what is put into it a moment later is announced
    expect(region.textContent).toBe('');
    expect(region.getAttribute('aria-live')).toBe('polite');
    await waitFor(() => expect(region.textContent).toMatch(/^Version 2 is restored as a draft \(version 5\)\. It is in the Content tab now; the site has not changed\./));
    expect(screen.getByRole('status')).toBe(region);
    expect(document.activeElement).toBe(region);
    expect(region.getAttribute('tabindex')).toBe('-1');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalled();
    // The editor reads the item again for another reason (a publish): the notice is there, and does not take the keyboard a second time
    unmount();
    (document.activeElement as HTMLElement | null)?.blur();
    render(<RestoredNotice restored={restored} onDismiss={onDismiss} />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Version 2 is restored/));
    expect(document.activeElement).not.toBe(screen.getByRole('status'));
    // Dismissed: the region stays, with nothing in it
    cleanup();
    const again = render(<RestoredNotice restored={null} onDismiss={onDismiss} />);
    expect(screen.getByRole('status').textContent).toBe('');
    again.unmount();
    void rerender;
  });
});

describe('EditorTabs', () => {
  afterEach(cleanup);
  it('has a History tab when an editor gives it one, after Content and SEO', () => {
    render(<EditorTabs seo={<p>seo</p>} history={<p>history</p>}><p>content</p></EditorTabs>);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Content', 'SEO', 'History']);
    // Tall enough to press on a phone
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toMatch(/\bmin-h-11\b/);
    cleanup();
    render(<EditorTabs seo={<p>seo</p>}><p>content</p></EditorTabs>);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Content', 'SEO']);
  });
});
