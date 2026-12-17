import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

vi.mock('../../../src/lib/samples/client', async (orig) => ({
  ...(await orig<typeof import('../../../src/lib/samples/client')>()),
  listSamples: vi.fn(),
  importSampleInto: vi.fn(),
}));

import { SampleGallery } from '../../../src/components/samples/sample-gallery';
import { listSamples, importSampleInto, GalleryRequestError, type PublicSample } from '../../../src/lib/samples/client';

const samples: PublicSample[] = [
  {
    name: 'Relay',
    set: 'relay',
    description: 'A team-scheduling app',
    starter: 'sveltekit',
    counts: { pages: 12, posts: 6, items: 40, media: 55, forms: 1 },
    size: 3771196,
    preview_image: 'https://www.loomwork.link/samples/relay.preview.png',
    sha256: 'a'.repeat(64),
    download_url: 'https://www.loomwork.link/samples/relay.loomwork.json',
  },
  {
    name: 'Harbor Table',
    set: 'harbor-table',
    description: 'A waterfront restaurant',
    starter: 'nuxt',
    counts: { pages: 9, posts: 4 },
    size: 7534668,
    preview_image: null,
    sha256: 'b'.repeat(64),
    download_url: null,
  },
];

const environments = [
  { id: 'e-dev', name: 'Development', type: 'DEVELOPMENT' },
  { id: 'e-prod', name: 'Production', type: 'PRODUCTION' },
];

const report = (dry: boolean, mode: 'merge' | 'replace' = 'merge') => ({
  dry_run: dry,
  mode,
  created: { pages: 12 },
  updated: {},
  skipped: {},
  deleted: mode === 'replace' ? { pages: 3 } : {},
  warnings: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listSamples).mockResolvedValue({ source: 'url', generated_at: null, samples });
  vi.mocked(importSampleInto).mockImplementation(async (_t, _e, o) => report(o.dryRun, o.mode) as never);
});

function renderGallery() {
  return render(<SampleGallery tenantId="t-1" environments={environments} defaultEnvironmentId="e-dev" />);
}

describe('SampleGallery', () => {
  it('renders a card per sample from the index', async () => {
    renderGallery();
    expect(await screen.findByRole('heading', { name: 'Relay' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Harbor Table' })).toBeTruthy();
    expect(screen.getByText('A team-scheduling app')).toBeTruthy();
    expect(screen.getByText(/sveltekit/i)).toBeTruthy();
    expect(screen.getByText(/12 pages/)).toBeTruthy();
    expect(screen.getByText(/3\.6 MB/)).toBeTruthy();
    const img = screen.getByAltText('Relay preview') as HTMLImageElement;
    expect(img.src).toBe('https://www.loomwork.link/samples/relay.preview.png');
    expect(screen.getByRole('link', { name: /download relay/i }).getAttribute('href')).toBe(samples[0]!.download_url);
  });

  it('needs a dry run before importing, then imports into the chosen environment', async () => {
    renderGallery();
    fireEvent.click(await screen.findByRole('button', { name: /use relay/i }));

    const importButton = screen.getByRole('button', { name: /^import into/i }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/target environment/i), { target: { value: 'e-prod' } });
    fireEvent.click(screen.getByRole('button', { name: /dry run/i }));
    await waitFor(() =>
      expect(importSampleInto).toHaveBeenCalledWith('t-1', 'e-prod', { set: 'relay', mode: 'merge', dryRun: true })
    );
    expect(await screen.findByText(/nothing has been changed yet/i)).toBeTruthy();

    await waitFor(() => expect((screen.getByRole('button', { name: /^import into/i }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /^import into/i }));
    await waitFor(() =>
      expect(importSampleInto).toHaveBeenLastCalledWith('t-1', 'e-prod', { set: 'relay', mode: 'merge', dryRun: false })
    );
    expect(await screen.findByText(/^Done\./)).toBeTruthy();
  });

  it('a new dry run is needed after changing the mode or environment', async () => {
    renderGallery();
    fireEvent.click(await screen.findByRole('button', { name: /use relay/i }));
    fireEvent.click(screen.getByRole('button', { name: /dry run/i }));
    await screen.findByText(/nothing has been changed yet/i);
    fireEvent.change(screen.getByLabelText(/target environment/i), { target: { value: 'e-prod' } });
    expect((screen.getByRole('button', { name: /^import into/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks for confirmation before a replace import', async () => {
    renderGallery();
    fireEvent.click(await screen.findByRole('button', { name: /use relay/i }));
    fireEvent.click(screen.getByRole('radio', { name: /replace/i }));
    fireEvent.click(screen.getByRole('button', { name: /dry run/i }));
    await waitFor(() =>
      expect(importSampleInto).toHaveBeenCalledWith('t-1', 'e-dev', { set: 'relay', mode: 'replace', dryRun: true })
    );
    await screen.findByText(/nothing has been changed yet/i);
    fireEvent.click(screen.getByRole('button', { name: /^import into/i }));
    expect(importSampleInto).toHaveBeenCalledTimes(1);
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /replace content/i }));
    await waitFor(() =>
      expect(importSampleInto).toHaveBeenLastCalledWith('t-1', 'e-dev', { set: 'relay', mode: 'replace', dryRun: false })
    );
  });

  it('shows import errors such as a checksum mismatch', async () => {
    vi.mocked(importSampleInto).mockRejectedValueOnce(new GalleryRequestError(422, "The package doesn't match its published checksum (sha256)."));
    renderGallery();
    fireEvent.click(await screen.findByRole('button', { name: /use relay/i }));
    fireEvent.click(screen.getByRole('button', { name: /dry run/i }));
    expect(await screen.findByText(/published checksum/)).toBeTruthy();
  });

  it('explains when the gallery is not available to this user', async () => {
    vi.mocked(listSamples).mockRejectedValueOnce(new GalleryRequestError(403, 'Sample content is not available in the read-only demo.'));
    renderGallery();
    expect(await screen.findByText(/not available in the read-only demo/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /use /i })).toBeNull();
  });

  it('meets the 44px touch target guideline on its buttons', async () => {
    renderGallery();
    const use = await screen.findByRole('button', { name: /use relay/i });
    expect(use.className).toMatch(/h-11|min-h-11/);
  });
});
