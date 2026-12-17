import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useParams: () => ({ pageType: 'landing-page', slug: 'about' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: ({ value }: { value: string }) => <textarea aria-label="Rich text" readOnly value={value ?? ''} />,
}));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';

describe('Page editor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders landing-page sections with their component's fields", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://x');
        if (url.pathname === '/api/cms/admin/page-types/') {
          return Response.json({
            data: [
              {
                id: 'pt',
                slug: 'landing-page',
                name: 'Landing page',
                schema: {
                  fields: [
                    { name: 'Headline', key: 'headline', type: 'short_text' },
                    { name: 'Sections', key: 'sections', type: 'component_picker', components: ['rich_text'] },
                  ],
                  components: {
                    rich_text: {
                      name: 'Rich text',
                      fields: [
                        { name: 'Heading', key: 'heading', type: 'short_text' },
                        { name: 'Body', key: 'body', type: 'wysiwyg' },
                      ],
                    },
                  },
                },
              },
            ],
          });
        }
        if (url.pathname === '/api/cms/pages/landing-page/about/') {
          return Response.json({
            data: {
              slug: 'about',
              name: 'About',
              page_type: 'landing-page',
              status: 'published',
              updated: '2026-12-16T00:00:00Z',
              published: '2026-12-16T00:00:00Z',
              fields: {
                headline: 'We build scheduling software',
                sections: [{ type: 'rich_text', fields: { heading: 'Why we started', body: '<p>Story</p>' } }],
              },
            },
          });
        }
        return new Response('{}', { status: 404 });
      })
    );
    render(<PageEditorPage />);
    expect(await screen.findByDisplayValue('Why we started')).toBeTruthy();
    expect(screen.getByDisplayValue('<p>Story</p>')).toBeTruthy();
    expect(screen.queryByText('No fields defined for this component')).toBeNull();
  });
});
