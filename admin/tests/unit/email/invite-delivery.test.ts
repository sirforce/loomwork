import { describe, it, expect, vi, beforeEach } from 'vitest';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@/components/ui/toaster', () => ({ toast }));

import { announceInviteDelivery } from '@/components/team/invite-delivery';

describe('announceInviteDelivery', () => {
  beforeEach(() => Object.values(toast).forEach((f) => f.mockReset()));

  it('confirms a sent invitation', () => {
    announceInviteDelivery({ email: 'a@example.com', token: 't', emailDelivery: 'sent' }, 'https://cms.example.com');
    expect(toast.success).toHaveBeenCalledWith('Invitation sent to a@example.com');
  });

  it('offers the link to copy when the email was not sent', () => {
    const writeText = vi.fn();
    Object.assign(navigator, { clipboard: { writeText } });
    announceInviteDelivery({ email: 'a@example.com', token: 'tok', emailDelivery: 'not_configured' }, 'https://cms.example.com');
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/email wasn.t sent/i),
      expect.objectContaining({ action: expect.objectContaining({ label: 'Copy invite link' }) })
    );
    toast.error.mock.calls[0][1].action.onClick();
    expect(writeText).toHaveBeenCalledWith('https://cms.example.com/invite/tok');
  });
});
