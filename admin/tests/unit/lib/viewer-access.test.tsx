import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ViewerAccessProvider, canExportContent, canExportFormEntries } from '@/lib/viewer-access';
import { ExportItemButton } from '@/components/transfer/export-item-button';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/content/forms/f1/entries' }));

import { Inbox } from '@/components/forms/inbox/inbox';
import { mockFetch, renderInWorkspace } from '../forms/helpers';

describe('export access (spec 058 visitor guards, proxy roles)', () => {
  it('never lets the read-only demo visitor export', () => {
    expect(canExportFormEntries({ isDemoVisitor: true, role: 'OWNER' })).toBe(false);
    expect(canExportContent({ isDemoVisitor: true, isSuperAdmin: true })).toBe(false);
  });

  it('lets any member export form entries (the forms proxy needs Viewer)', () => {
    expect(canExportFormEntries({ role: 'VIEWER' })).toBe(true);
  });

  it('lets admins, owners and super admins export content (the content proxy needs Admin)', () => {
    expect(canExportContent({ role: 'EDITOR' })).toBe(false);
    expect(canExportContent({ role: 'VIEWER' })).toBe(false);
    expect(canExportContent({ role: 'ADMIN' })).toBe(true);
    expect(canExportContent({ role: 'OWNER' })).toBe(true);
    expect(canExportContent({ role: 'EDITOR', isSuperAdmin: true })).toBe(true);
    // Role not known yet: show it, the server still decides
    expect(canExportContent({})).toBe(true);
  });
});

describe('ExportItemButton', () => {
  it('is hidden for the demo visitor and for editors', () => {
    const { rerender } = render(
      <ViewerAccessProvider value={{ isDemoVisitor: true, role: 'VIEWER' }}>
        <ExportItemButton selector="post:x" />
      </ViewerAccessProvider>
    );
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
    rerender(
      <ViewerAccessProvider value={{ role: 'EDITOR' }}>
        <ExportItemButton selector="post:x" />
      </ViewerAccessProvider>
    );
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
    rerender(
      <ViewerAccessProvider value={{ role: 'ADMIN' }}>
        <ExportItemButton selector="post:x" />
      </ViewerAccessProvider>
    );
    expect(screen.getByRole('button', { name: /export/i })).toBeTruthy();
  });
});

describe('Inbox export', () => {
  afterEach(() => vi.unstubAllGlobals());
  const list = { data: [], meta: { count: 0, next_page: null, previous_page: null } };

  it('offers Export to members', async () => {
    mockFetch({ 'GET /api/forms/f1/submissions': list });
    renderInWorkspace(
      <ViewerAccessProvider value={{ role: 'VIEWER' }}>
        <Inbox />
      </ViewerAccessProvider>
    );
    expect(await screen.findByRole('button', { name: /export/i })).toBeTruthy();
  });

  it('hides Export from the read-only demo visitor (the server refuses it)', async () => {
    mockFetch({ 'GET /api/forms/f1/submissions': list });
    renderInWorkspace(
      <ViewerAccessProvider value={{ isDemoVisitor: true, role: 'VIEWER' }}>
        <Inbox />
      </ViewerAccessProvider>
    );
    await screen.findByLabelText('Search entries');
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
  });
});
