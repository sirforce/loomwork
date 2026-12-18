import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

let processor: ((job: unknown) => Promise<unknown>) | undefined;
vi.mock('bullmq', () => ({
  Worker: vi.fn().mockImplementation(function (_name: string, fn: typeof processor) {
    processor = fn;
    return { on: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
  }),
  Queue: vi.fn(),
}));
vi.mock('../../../src/jobs/queue.config.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  getRedisConnection: vi.fn().mockReturnValue({}),
}));
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: { webhook: { findUnique: vi.fn() } },
}));
vi.mock('../../../src/modules/webhooks/webhooks.service.js', () => ({
  WebhooksService: vi.fn().mockImplementation(function () { return { recordDelivery: vi.fn().mockResolvedValue(undefined) }; }),
}));

import { prisma } from '../../../src/shared/database/client.js';
import * as auditWriter from '../../../src/shared/audit/writer.js';
import { createWebhookWorker, closeWebhookWorker } from '../../../src/jobs/webhooks/webhook.worker.js';

const webhook = { id: 'wh-1', organizationId: 'org-1', name: 'Deploy hook', url: 'https://hooks.test/x', secret: 's3cret-signing-key', isActive: true };
const job = (attemptsMade: number, attempts = 5) => ({
  data: { webhookId: 'wh-1', event: 'page.published', payload: { title: 'Private title' } },
  attemptsMade,
  opts: { attempts },
});

describe('webhook deliveries that end up failing are audited (spec 056)', () => {
  let record: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    await closeWebhookWorker();
    createWebhookWorker();
    vi.mocked(prisma.webhook.findUnique).mockResolvedValue(webhook as never);
    record = vi.spyOn(auditWriter, 'recordAuditEvent').mockImplementation(() => {});
  });
  afterEach(() => {
    record.mockRestore();
    vi.unstubAllGlobals();
  });

  it('records the last failed attempt as the system', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 502 }));
    await expect(processor!(job(4))).rejects.toThrow('Server error: 502');
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actorType: 'system',
        action: 'webhook.delivery.failed',
        outcome: 'failure',
        resourceType: 'webhook',
        resourceId: 'wh-1',
        resourceName: 'Deploy hook',
        metadata: { event: 'page.published', status: 502, attempts: 5, error: 'Server error: 502' },
      })
    );
    const json = JSON.stringify(record.mock.calls);
    expect(json).not.toContain('Private title');
    expect(json).not.toContain('s3cret');
  });

  it('does not record attempts that will be retried', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 502 }));
    await expect(processor!(job(1))).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });

  it('records 4xx answers, which are not retried', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 410 }));
    await processor!(job(0));
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'webhook.delivery.failed', metadata: expect.objectContaining({ status: 410, attempts: 1 }) }));
  });

  it('records nothing for successful deliveries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }));
    await processor!(job(0));
    expect(record).not.toHaveBeenCalled();
  });

  it('records a blocked destination without retrying or crashing', async () => {
    // Production policy refuses loopback; the worker must fail the delivery with a clear history entry
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    vi.mocked(prisma.webhook.findUnique).mockResolvedValue({ ...webhook, url: 'http://127.0.0.1/hook' } as never);
    try {
      const result = await processor!(job(0));
      expect(result).toMatchObject({ delivered: false, noRetry: true, error: 'Destination not allowed' });
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'webhook.delivery.failed',
          metadata: expect.objectContaining({ error: 'Destination not allowed', status: null }),
        })
      );
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});
