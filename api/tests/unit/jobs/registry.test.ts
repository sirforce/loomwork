import { describe, it, expect, vi, beforeEach } from 'vitest';

const fakeWorker = () => ({ on: vi.fn(), close: vi.fn().mockResolvedValue(undefined) });
const queue = {
  add: vi.fn().mockResolvedValue({ id: 'job-1' }),
  getRepeatableJobs: vi.fn().mockResolvedValue([]),
  removeRepeatableByKey: vi.fn().mockResolvedValue(true),
  close: vi.fn().mockResolvedValue(undefined),
};
const workerQueues: string[] = [];

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () { return queue; }),
  Worker: vi.fn().mockImplementation(function (name: string) {
    workerQueues.push(name);
    return fakeWorker();
  }),
  QueueEvents: vi.fn().mockImplementation(function () { return { on: vi.fn(), close: vi.fn() }; }),
}));
vi.mock('../../../src/jobs/queue.config.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  getRedisConnection: vi.fn().mockReturnValue({ host: 'localhost', port: 6379, maxRetriesPerRequest: null }),
}));

import { workerRegistry, startWorkers } from '../../../src/jobs/registry.js';
import { QUEUE_NAMES } from '../../../src/jobs/queue.config.js';

describe('worker registry (spec 058 §8b)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workerQueues.length = 0;
  });

  it('registers the scheduling and version-cleanup workers alongside the others', () => {
    const names = workerRegistry().map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['content', 'search', 'media', 'webhooks', 'dead-letter', 'forms', 'audit-prune', 'retention-prune', 'form-upload-sweep', 'backups-nightly', 'scheduling', 'version-cleanup', 'share-cards']));
  });

  it('starts every worker and schedules the recurring jobs', async () => {
    const result = await startWorkers(undefined, () => {});
    expect(workerQueues).toEqual(expect.arrayContaining([QUEUE_NAMES.SCHEDULING, QUEUE_NAMES.VERSION_CLEANUP, QUEUE_NAMES.BACKUPS_NIGHTLY]));
    expect(result.started).toEqual(workerRegistry().map((e) => e.name));
    const scheduled = queue.add.mock.calls.map((c) => c[0]);
    expect(scheduled).toEqual(expect.arrayContaining(['process-schedules', 'daily-cleanup', 'daily-retention-prune', 'daily-form-upload-sweep', 'backups:nightly']));
  });

  it('keeps going when a schedule fails', async () => {
    const errors: string[] = [];
    const entries = [
      { name: 'a', start: vi.fn(), schedule: vi.fn().mockRejectedValue(new Error('redis down')), close: vi.fn() },
      { name: 'b', start: vi.fn(), close: vi.fn() },
    ];
    const result = await startWorkers(entries, (m) => errors.push(m));
    expect(result.started).toEqual(['a', 'b']);
    expect(entries[1]!.start).toHaveBeenCalled();
    expect(errors.join()).toContain('a');
  });
});
