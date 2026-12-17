import { describe, it, expect, vi } from 'vitest';
import { AuditWriter, type AuditSink } from '../../../src/shared/audit/writer.js';
import type { AuditEventInput } from '../../../src/shared/audit/types.js';

const event = (n: number): AuditEventInput => ({ actorType: 'system', action: `test.${n}` });

describe('AuditWriter (spec 056): buffered, batched, never throws', () => {
  it('writes recorded events in batches on flush', async () => {
    const write = vi.fn<Parameters<AuditSink['write']>, ReturnType<AuditSink['write']>>().mockResolvedValue();
    const writer = new AuditWriter({ sink: { write }, maxBatch: 2, flushIntervalMs: 10_000 });
    writer.record(event(1));
    writer.record(event(2));
    writer.record(event(3));
    await writer.flush();
    const batches = write.mock.calls.map((c) => c[0].map((e) => e.action));
    expect(batches.flat()).toEqual(['test.1', 'test.2', 'test.3']);
    expect(Math.max(...batches.map((b) => b.length))).toBeLessThanOrEqual(2);
    await writer.close();
  });

  it('flushes on a timer without being asked', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writer = new AuditWriter({ sink: { write }, flushIntervalMs: 5 });
    writer.record(event(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(write).toHaveBeenCalledTimes(1);
    await writer.close();
  });

  it('survives sink failures: logs them and keeps going', async () => {
    const onError = vi.fn();
    const write = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(undefined);
    const writer = new AuditWriter({ sink: { write }, flushIntervalMs: 10_000, onError });
    writer.record(event(1));
    await expect(writer.flush()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
    writer.record(event(2));
    await writer.flush();
    expect(write).toHaveBeenLastCalledWith([expect.objectContaining({ action: 'test.2' })]);
    await writer.close();
  });

  it('drops the oldest events past the queue limit instead of growing without bound', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writer = new AuditWriter({ sink: { write }, maxQueue: 2, flushIntervalMs: 10_000, onError: () => {} });
    writer.record(event(1));
    writer.record(event(2));
    writer.record(event(3));
    await writer.flush();
    expect(write.mock.calls.flatMap((c) => c[0].map((e: AuditEventInput) => e.action))).toEqual(['test.2', 'test.3']);
    await writer.close();
  });

  it('stamps a timestamp and a success outcome when none is given', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writer = new AuditWriter({ sink: { write }, flushIntervalMs: 10_000 });
    writer.record(event(1));
    await writer.flush();
    expect(write.mock.calls[0][0][0]).toMatchObject({ outcome: 'success', timestamp: expect.any(Date) });
    await writer.close();
  });
});
