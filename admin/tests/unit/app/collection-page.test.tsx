import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useParams: () => ({ key: currentKey }),
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));
let currentKey = 'products';

const getCollection = vi.fn();
const listCollectionItems = vi.fn();
vi.mock('@/lib/cms-api', async (orig) => {
  const actual = await orig<typeof import('@/lib/cms-api')>();
  return { ...actual, cmsApi: { getCollection: (...a: unknown[]) => getCollection(...a), listCollectionItems: (...a: unknown[]) => listCollectionItems(...a) } };
});

import { CMSApiError } from '@/lib/cms-api';
import CollectionItemsPage from '@/app/(dashboard)/content/collections/[key]/page';

describe('collection page when the collection does not exist', () => {
  beforeEach(() => {
    getCollection.mockReset();
    listCollectionItems.mockReset();
    getCollection.mockRejectedValue(new CMSApiError(404, { error: 'Collection "x" not found' }));
    listCollectionItems.mockRejectedValue(new CMSApiError(404, { error: 'not found' }));
  });

  it('explains that the commerce catalog is not installed and links to Settings → Commerce, without logging an error', async () => {
    currentKey = 'products';
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CollectionItemsPage />);
    expect(await screen.findByText(/commerce catalog isn.t installed/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /settings.+commerce/i }).getAttribute('href')).toBe('/settings/commerce');
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('shows a plain not-found message for other collections', async () => {
    currentKey = 'recipes';
    render(<CollectionItemsPage />);
    expect(await screen.findByText(/no collection called .recipes. in this environment/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /all collections/i }).getAttribute('href')).toBe('/content/collections');
  });
});
