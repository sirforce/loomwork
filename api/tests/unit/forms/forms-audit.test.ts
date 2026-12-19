import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    organization: { findUniqueOrThrow: vi.fn() },
    formSubmission: { create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('../../../src/modules/forms/resend.js', () => ({ sendEmail: vi.fn() }));

import { prisma } from '../../../src/shared/database/client.js';
import { sendEmail } from '../../../src/modules/forms/resend.js';
import * as auditWriter from '../../../src/shared/audit/writer.js';
import { submitForm } from '../../../src/modules/forms/forms.service.js';
import { setHookSource } from '../../../src/shared/hooks/runner.js';

// This test scripts every database answer. Hooks (spec 067) add lookups of their own and have their own tests.
setHookSource('gates', null);

const env = { resendApiKey: 're_test', from: 'Forms <forms@example.test>', notifyTo: 'info@example.test' };
const input = { name: 'Ada', email: 'ada@example.com', message: 'A private question' };

describe('form pipeline steps are audited (spec 056)', () => {
  let record: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.organization.findUniqueOrThrow).mockResolvedValue({ name: 'Acme', settings: {} } as never);
    vi.mocked(prisma.formSubmission.create).mockResolvedValue({ id: 'sub-1' } as never);
    vi.mocked(prisma.formSubmission.update).mockResolvedValue({} as never);
    record = vi.spyOn(auditWriter, 'recordAuditEvent').mockImplementation(() => {});
  });
  afterEach(() => record.mockRestore());

  it('records the notification email as sent', async () => {
    vi.mocked(sendEmail).mockResolvedValue(undefined as never);
    await submitForm('org-1', 'contact', input, {}, env);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actorType: 'system',
        action: 'forms.notification.sent',
        outcome: 'success',
        resourceType: 'form_submission',
        resourceId: 'sub-1',
        resourceName: 'contact',
      })
    );
    expect(JSON.stringify(record.mock.calls)).not.toContain('A private question');
    expect(JSON.stringify(record.mock.calls)).not.toContain('ada@example.com');
  });

  it('records a failed notification', async () => {
    vi.mocked(sendEmail).mockRejectedValue(new Error('Resend said no'));
    await submitForm('org-1', 'contact', input, {}, env);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'forms.notification.failed', outcome: 'failure' }));
  });
});
