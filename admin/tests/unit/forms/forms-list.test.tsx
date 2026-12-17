import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/content/forms' }));

import { FormsList, formKeyFrom } from '@/components/forms/forms-list';
import { Sidebar } from '@/components/layout/sidebar';
import { bodyOf, contactDef, mockFetch } from './helpers';

const forms = {
  data: [
    { id: 'f1', key: 'contact', name: 'Contact', status: 'published', response_count: 12, last_response_at: new Date().toISOString() },
    { id: 'f2', key: 'catering', name: 'Catering inquiry', status: 'draft', response_count: 0 },
  ],
};

describe('FormsList', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    push.mockReset();
  });

  it('lists forms with status and responses, and searches', async () => {
    mockFetch({ 'GET /api/forms': forms });
    render(<FormsList />);
    expect(await screen.findByRole('link', { name: 'Contact' })).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getAllByText('Published').length).toBeGreaterThan(1); // badge and the status filter
    fireEvent.change(screen.getByLabelText('Search forms'), { target: { value: 'cater' } });
    expect(screen.queryByRole('link', { name: 'Contact' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Catering inquiry' })).toBeTruthy();
  });

  it('creates a form from a template', async () => {
    const fetch = mockFetch({
      'GET /api/forms': forms,
      'GET /api/forms/templates': { data: [{ id: 'nps', name: 'NPS survey', description: 'How likely…', definition: contactDef }] },
      'POST /api/forms/from-template': { data: { id: 'f9', key: 'nps-survey', name: 'NPS survey' } },
    });
    render(<FormsList />);
    await screen.findByRole('link', { name: 'Contact' });
    fireEvent.click(screen.getByRole('button', { name: /new form/i }));
    fireEvent.click(await screen.findByRole('radio', { name: /nps survey/i }));
    expect((screen.getByLabelText('Key') as HTMLInputElement).value).toBe('nps-survey');
    fireEvent.click(screen.getByRole('button', { name: 'Create form' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/content/forms/f9'));
    const call = fetch.mock.calls.find((c) => String(c[0]) === '/api/forms/from-template')!;
    expect(bodyOf(call)).toEqual({ template: 'nps', key: 'nps-survey', name: 'NPS survey' });
  });

  it('shows the empty state', async () => {
    mockFetch({ 'GET /api/forms': { data: [] } });
    render(<FormsList />);
    expect(await screen.findByText('No forms yet')).toBeTruthy();
  });

  it('derives unique form keys', () => {
    expect(formKeyFrom('Catering Inquiry!', [])).toBe('catering-inquiry');
    expect(formKeyFrom('Contact', ['contact'])).toBe('contact-2');
  });

  it('is in the sidebar under Content', () => {
    render(<Sidebar />);
    expect(screen.getByRole('link', { name: 'Forms' }).getAttribute('href')).toBe('/content/forms');
  });
});
