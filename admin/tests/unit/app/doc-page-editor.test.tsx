import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useParams: () => ({ pageType: '*', slug: 'doc-abc123-install' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: ({ value }: { value: string }) => <textarea aria-label="Rich text" readOnly value={value ?? ''} />,
}));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';

describe('Page editor on a doc page (spec 075)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows its title, where it is in the documentation, and its three fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://x');
        if (url.pathname.endsWith('/pages/*/doc-abc123-install/')) {
          return Response.json({
            data: { slug: 'doc-abc123-install', name: 'doc-abc123-install', page_type: null, status: 'draft', updated: '2026-12-19T00:00:00Z', published: null, fields: { title: 'Install', summary: 'How to install', body: '<p>Steps</p>' }, doc: { workspace: 'api', version: '2.0', slug: 'install', path: 'guides/install' } },
          });
        }
        return Response.json({ data: [] });
      })
    );
    render(<PageEditorPage />);
    expect(await screen.findByRole('heading', { name: 'Install' })).toBeTruthy();
    expect(screen.getAllByText('Docs: api 2.0 / guides/install').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Back to Docs/ })).toBeTruthy();
    expect(screen.getByText('Summary')).toBeTruthy();
    expect((screen.getByLabelText('Rich text') as HTMLTextAreaElement).value).toBe('<p>Steps</p>');
    // Not the fields of an ordinary single page
    expect(screen.queryByText('Content', { selector: 'label' })).toBeNull();
  });
});
