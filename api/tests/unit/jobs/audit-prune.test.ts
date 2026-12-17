import { describe, it, expect, vi, beforeEach } from 'vitest';

const queue = {
  add: vi.fn().mockResolvedValue({ id: 'job-1' }),
  getRepeatableJobs: vi.fn().mockResolvedValue([{ name: 'daily-audit-prune', key: 'old-key' }, { name: 'other', key: 'x' }]),
  removeRepeatableByKey: vi.fn().mockResolvedValue(true),
  close: vi.fn().mockResolvedValue(undefined),
};
let processor: ((job: { data: { organizationId?: string } }) => Promise<unknown>) | undefined;

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return queue; }),
  Worker: vi.fn().mockImplementation(function (_name: string, fn: typeof processor) {
    processor = fn;
    return { on: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
  }),
}));
vi.mock('../../../src/jobs/queue.config.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  getRedisConnection: vi.fn().mockReturnValue({ host: 'localhost', port: 6379, maxRetriesPerRequest: null }),
}));
vi.mock('../../../src/modules/audit/audit.service.js', () => ({
  pruneAuditEvents: vi.fn().mockResolvedValue({ organizations: [{ organizationId: 'o1', retention: '30d', cutoff: 'c', deleted: 4 }] }),
}));

import { scheduleAuditPrune, triggerAuditPrune, AUDIT_PRUNE_SCHEDULE } from '../../../src/jobs/audit-prune/audit-prune.queue.js';
import { createAuditPruneWorker } from '../../../src/jobs/audit-prune/audit-prune.worker.js';
import { pruneAuditEvents } from '../../../src/modules/audit/audit.service.js';
import { QUEUE_NAMES } from '../../../src/jobs/queue.config.js';

describe('audit prune job (spec 056)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('has its own queue', () => {
    expect(QUEUE_NAMES.AUDIT_PRUNE).toBe('audit-prune');
  });

  it('schedules one daily repeatable job, replacing an earlier schedule', async () => {
    await scheduleAuditPrune();
    expect(queue.removeRepeatableByKey).toHaveBeenCalledWith('old-key');
    expect(queue.removeRepeatableByKey).toHaveBeenCalledTimes(1);
    expect(queue.add).toHaveBeenCalledWith('daily-audit-prune', {}, { repeat: { pattern: AUDIT_PRUNE_SCHEDULE } });
  });

  it('can run now for one organization', async () => {
    await triggerAuditPrune('o1');
    expect(queue.add).toHaveBeenCalledWith('manual-audit-prune', { organizationId: 'o1' });
  });

  it('prunes every organization by its retention', async () => {
    createAuditPruneWorker();
    const result = await processor!({ data: {} });
    expect(pruneAuditEvents).toHaveBeenCalledWith({});
    expect(result).toEqual({ organizations: 1, deleted: 4 });
  });
});
