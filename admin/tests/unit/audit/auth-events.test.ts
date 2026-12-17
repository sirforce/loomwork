import { describe, it, expect } from 'vitest';
import { authAuditEvent, accountLinkedEvent, requestContextFromHeaders } from '../../../src/lib/audit/auth-events';

class FakeApiError extends Error {
  constructor(public status: string, public statusCode: number, public body?: { code?: string }) {
    super(status);
  }
}

const user = { id: 'u1', email: 'ada@example.com' };

describe('BetterAuth audit events (spec 056)', () => {
  it('records a successful email sign-in', () => {
    expect(authAuditEvent({ path: '/sign-in/email', body: { email: 'ada@example.com', password: 'secret-password' }, returned: { token: 't' }, newSession: { user } })).toEqual({
      action: 'auth.sign_in',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actorType: 'USER',
      actorId: 'u1',
      actorEmail: 'ada@example.com',
      resourceType: 'user',
      resourceId: 'u1',
      metadata: { method: 'email' },
    });
  });

  it('records a failed sign-in with the attempted email, never the password', () => {
    const event = authAuditEvent({
      path: '/sign-in/email',
      body: { email: 'ada@example.com', password: 'wrong-password-123' },
      returned: new FakeApiError('UNAUTHORIZED', 401, { code: 'INVALID_EMAIL_OR_PASSWORD' }),
    });
    expect(event).toMatchObject({
      action: 'auth.sign_in.failed',
      outcome: 'FAILURE',
      actorType: 'ANONYMOUS',
      actorEmail: 'ada@example.com',
      metadata: { method: 'email', status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' },
    });
    expect(JSON.stringify(event)).not.toContain('wrong-password');
  });

  it('records OAuth sign-in from the callback', () => {
    expect(authAuditEvent({ path: '/callback/:id', params: { id: 'google' }, returned: new FakeApiError('FOUND', 302), newSession: { user } })).toMatchObject({
      action: 'auth.sign_in',
      outcome: 'SUCCESS',
      metadata: { method: 'google' },
    });
  });

  it('records a failed OAuth callback', () => {
    expect(authAuditEvent({ path: '/callback/:id', params: { id: 'google' }, returned: new FakeApiError('FOUND', 302) })).toBeNull();
    expect(authAuditEvent({ path: '/callback/:id', params: { id: 'google' }, returned: new FakeApiError('BAD_REQUEST', 400) })).toMatchObject({
      action: 'auth.sign_in.failed',
      metadata: { method: 'google' },
    });
  });

  it('records sign-up, password changes, resets and email verification', () => {
    expect(authAuditEvent({ path: '/sign-up/email', body: { email: 'new@example.com' }, newSession: { user } })?.action).toBe('auth.sign_up');
    expect(authAuditEvent({ path: '/change-password', session: { user }, returned: {} })).toMatchObject({ action: 'auth.password.changed', actorId: 'u1' });
    expect(authAuditEvent({ path: '/change-password', session: { user }, returned: new FakeApiError('BAD_REQUEST', 400) })).toMatchObject({
      action: 'auth.password.change_failed',
      outcome: 'FAILURE',
    });
    expect(authAuditEvent({ path: '/request-password-reset', body: { email: 'ada@example.com' }, returned: {} })).toMatchObject({
      action: 'auth.password.reset_requested',
      actorEmail: 'ada@example.com',
    });
    expect(authAuditEvent({ path: '/reset-password', body: { newPassword: 'x', token: 'tok' }, returned: {} })).toMatchObject({ action: 'auth.password.reset' });
    expect(authAuditEvent({ path: '/verify-email', returned: { user } })).toMatchObject({ action: 'auth.email.verified', actorId: 'u1' });
    expect(authAuditEvent({ path: '/unlink-account', session: { user }, body: { providerId: 'google' }, returned: {} })).toMatchObject({
      action: 'auth.oauth.unlinked',
      metadata: { provider: 'google' },
    });
  });

  it('records sign-out from the session captured before it ends', () => {
    expect(authAuditEvent({ path: '/sign-out', session: { user }, returned: {} })).toMatchObject({ action: 'auth.sign_out', actorId: 'u1' });
  });

  it('ignores reads such as get-session', () => {
    expect(authAuditEvent({ path: '/get-session', session: { user }, returned: {} })).toBeNull();
  });

  it('records OAuth account links, not password accounts', () => {
    expect(accountLinkedEvent({ userId: 'u1', providerId: 'google' })).toMatchObject({ action: 'auth.oauth.linked', resourceId: 'u1', metadata: { provider: 'google' } });
    expect(accountLinkedEvent({ userId: 'u1', providerId: 'credential' })).toBeNull();
  });

  it('reads IP and user agent from request headers', () => {
    const ctx = requestContextFromHeaders(new Headers({ 'x-forwarded-for': '198.51.100.7, 10.0.0.2', 'user-agent': 'UA' }));
    expect(ctx).toMatchObject({ ipAddress: '198.51.100.7', userAgent: 'UA' });
  });
});
