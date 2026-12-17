import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FormPreview } from '@/components/forms/builder/form-preview';
import { contactDef } from './helpers';

describe('FormPreview (live preview with the engine)', () => {
  it('walks the steps, validates, shows conditional fields and calculations, and picks the ending', () => {
    render(<FormPreview definition={contactDef} formName="Contact" device="desktop" />);
    expect(screen.getByRole('heading', { name: 'About you' })).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');

    // Required fields block the step
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getAllByText('This field is required')).toHaveLength(2);
    expect(screen.getByLabelText(/your name/i).getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('Please enter a valid email address')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /next/i }));

    // Step 2: guests only appears for catering
    expect(screen.getByRole('heading', { name: 'Your request' })).toBeTruthy();
    expect(screen.queryByLabelText(/how many guests/i)).toBeNull();
    fireEvent.click(screen.getByLabelText('Catering'));
    fireEvent.change(screen.getByLabelText(/how many guests/i), { target: { value: '10' } });
    expect(screen.getByText('450')).toBeTruthy();
    expect(screen.getByText('Score 10')).toBeTruthy();

    // Back keeps answers
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect((screen.getByLabelText(/your name/i) as HTMLInputElement).value).toBe('Ada');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));

    fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    expect(screen.getByRole('heading', { name: 'Thanks Ada!' })).toBeTruthy();
    expect(screen.getByText('Our events team replies within a day.')).toBeTruthy();
  });

  it('renders the single-page layout and the fallback ending', () => {
    render(<FormPreview definition={{ ...contactDef, layout: 'single' }} formName="Contact" device="mobile" />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: 'Bo' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bo@example.com' } });
    fireEvent.click(screen.getByLabelText('Something else'));
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    expect(screen.getByRole('heading', { name: 'Thanks!' })).toBeTruthy();
  });

  it('switches device', () => {
    let device = 'desktop';
    const { container } = render(<FormPreview definition={contactDef} formName="Contact" device="mobile" onDeviceChange={(d) => (device = d)} />);
    expect(container.querySelector('[data-device="mobile"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Desktop' }));
    expect(device).toBe('desktop');
  });
});
