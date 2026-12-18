import { describe, it, expect, vi, beforeEach } from 'vitest';

const findFirst = vi.fn();
vi.mock('../../../src/lib/db', () => ({ prisma: { invite: { findFirst: (...a: unknown[]) => findFirst(...a) } } }));

import {
  signupMode,
  refuseSignup,
  refuseUserCreate,
  allowSignupEmailOnce,
  BOOTSTRAP_SIGNUP_HEADER,
  emailSendingConfigured,
} from '../../../src/lib/signup-mode';

describe('signupMode', () => {
  it('defaults to invite', () => {
    expect(signupMode({})).toBe('invite');
    expect(signupMode({ ADMIN_SIGNUP: 'open' })).toBe('open');
    expect(signupMode({ ADMIN_SIGNUP: 'OPEN' })).toBe('open');
  });
});

describe('refuseSignup', () => {
  beforeEach(() => {
    findFirst.mockReset();
    vi.stubEnv('PROVISIONING_SECRET', 'test-provisioning-secret');
  });

  it('allows bootstrap sign-up with the provisioning secret header', async () => {
    const headers = new Headers({ [BOOTSTRAP_SIGNUP_HEADER]: 'test-provisioning-secret' });
    expect(await refuseSignup('admin@loomwork.local', headers, { ADMIN_SIGNUP: 'invite' })).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('requires a pending invite in invite mode', async () => {
    findFirst.mockResolvedValue(null);
    expect(await refuseSignup('x@example.com', new Headers(), { ADMIN_SIGNUP: 'invite' })).toMatchObject({
      status: 'FORBIDDEN',
    });
    findFirst.mockResolvedValue({ id: 'i-1' });
    expect(await refuseSignup('x@example.com', new Headers(), { ADMIN_SIGNUP: 'invite' })).toBeNull();
  });

  it('allows anyone in open mode', async () => {
    expect(await refuseSignup('x@example.com', new Headers(), { ADMIN_SIGNUP: 'open' })).toBeNull();
  });
});

describe('refuseUserCreate', () => {
  beforeEach(() => findFirst.mockReset());

  it('honours an email allowed by the sign-up hook', async () => {
    allowSignupEmailOnce('Ada@Example.com');
    expect(await refuseUserCreate('ada@example.com', { ADMIN_SIGNUP: 'invite' })).toBeNull();
    // Consumed once
    findFirst.mockResolvedValue(null);
    expect(await refuseUserCreate('ada@example.com', { ADMIN_SIGNUP: 'invite' })).toMatchObject({ status: 'FORBIDDEN' });
  });
});

describe('emailSendingConfigured', () => {
  it('is true only when Resend is fully set', () => {
    expect(emailSendingConfigured({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@b.co' })).toBe(true);
    expect(emailSendingConfigured({ RESEND_API_KEY: 're_x' })).toBe(false);
    expect(emailSendingConfigured({})).toBe(false);
  });
});
