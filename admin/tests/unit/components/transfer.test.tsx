import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ImportReportView } from '../../../src/components/transfer/import-report';
import { ExportItemButton } from '../../../src/components/transfer/export-item-button';

vi.mock('../../../src/lib/transfer-client', async (orig) => ({
  ...(await orig<typeof import('../../../src/lib/transfer-client')>()),
  exportContent: vi.fn(async () => ({ format: 'loomwork-package', source: { slug: 'acme' }, scope: { kind: 'item' } })),
  downloadPackage: vi.fn(),
}));
import { exportContent, downloadPackage } from '../../../src/lib/transfer-client';

const zero = { page_types: 0, collections: 0, authors: 0, categories: 0, tags: 0, pages: 0, posts: 0, collection_items: 0, media: 0 };

describe('ImportReportView', () => {
  it('shows only the kinds that change, and any warnings', () => {
    render(
      <ImportReportView
        report={{
          dry_run: true,
          mode: 'replace',
          created: { ...zero, pages: 3, media: 2 },
          updated: { ...zero, posts: 1 },
          skipped: zero,
          deleted: { ...zero, pages: 4 },
          warnings: ['Author "x" not found'],
        }}
      />
    );
    expect(screen.getByText('Pages')).toBeTruthy();
    expect(screen.getByText('Posts')).toBeTruthy();
    expect(screen.queryByText('Tags')).toBeNull();
    expect(screen.getByText('Author "x" not found')).toBeTruthy();
    expect(screen.getByText(/preview/i)).toBeTruthy();
  });
});

describe('ExportItemButton', () => {
  afterEach(() => vi.clearAllMocks());

  it('exports the item with its media and downloads it', async () => {
    render(<ExportItemButton selector="post:cold-brew" />);
    fireEvent.click(screen.getByRole('button', { name: /export/i }));
    await waitFor(() => expect(downloadPackage).toHaveBeenCalled());
    expect(exportContent).toHaveBeenCalledWith({ items: ['post:cold-brew'], includeMedia: 'inline' });
  });
});
