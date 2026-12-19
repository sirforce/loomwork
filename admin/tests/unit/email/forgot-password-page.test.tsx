import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const requestPasswordReset = vi.fn();
vi.mock('@/lib/auth-client', () => ({ authClient: { requestPasswordReset: (...a: unknown[]) => requestPasswordReset(...a) } }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import ForgotPasswordPage from '@/app/(auth)/forgot-password/page';

describe('forgot password page', () => {
  beforeEach(() => requestPasswordReset.mockReset());

  it('calls BetterAuth request-password-reset (the endpoint that exists) and shows a neutral confirmation', async () => {
    requestPasswordReset.mockResolvedValue({ data: { status: true }, error: null });
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledWith({ email: 'ada@example.com', redirectTo: '/reset-password' }, { headers: {} }));
    expect(await screen.findByText(/check your email/i)).toBeTruthy();
    // Doesn't claim the account exists
    expect(screen.getByText(/if an account exists for ada@example.com/i)).toBeTruthy();
  });
});
