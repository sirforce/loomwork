import { describe, it, expect, vi, beforeEach } from 'vitest';

const queue = {
  add: vi.fn().mockResolvedValue({ id: 'job-1' }),
  getRepeatableJobs: vi.fn().mockResolvedValue([{ name: 'backups:nightly', key: 'old-key' }, { name: 'other', key: 'x' }]),
  removeRepeatableByKey: vi.fn().mockResolvedValue(true),
  close: vi.fn().mockResolvedValue(undefined),
};
let processor: (() => Promise<unknown>) | undefined;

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
vi.mock('../../../src/modules/transfer/nightly.service.js', () => ({
  runNightlyBackups: vi.fn().mockResolvedValue({ exported: 3, failed: 1, deleted: 2 }),
}));

import { scheduleBackupsNightly, triggerBackupsNightly, BACKUPS_NIGHTLY_SCHEDULE } from '../../../src/jobs/backups-nightly/backups-nightly.queue.js';
import { createBackupsNightlyWorker } from '../../../src/jobs/backups-nightly/backups-nightly.worker.js';
import { runNightlyBackups } from '../../../src/modules/transfer/nightly.service.js';
import { QUEUE_NAMES } from '../../../src/jobs/queue.config.js';

describe('backups:nightly job (spec 058 §5)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('has its own queue and runs at 02:30 UTC', () => {
    expect(QUEUE_NAMES.BACKUPS_NIGHTLY).toBe('backups-nightly');
    expect(BACKUPS_NIGHTLY_SCHEDULE).toBe('30 2 * * *');
  });

  it('schedules one repeatable job, replacing an earlier schedule', async () => {
    await scheduleBackupsNightly();
    expect(queue.removeRepeatableByKey).toHaveBeenCalledWith('old-key');
    expect(queue.removeRepeatableByKey).toHaveBeenCalledTimes(1);
    expect(queue.add).toHaveBeenCalledWith('backups:nightly', {}, { repeat: { pattern: '30 2 * * *', tz: 'UTC' } });
  });

  it('can run now', async () => {
    await triggerBackupsNightly();
    expect(queue.add).toHaveBeenCalledWith('manual-backups-nightly', {});
  });

  it('runs the backups and returns the counts', async () => {
    createBackupsNightlyWorker();
    expect(await processor!()).toEqual({ exported: 3, failed: 1, deleted: 2 });
    expect(runNightlyBackups).toHaveBeenCalled();
  });
});
