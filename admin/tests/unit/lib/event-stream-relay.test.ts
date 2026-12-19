import { describe, expect, it, vi } from 'vitest';
import { relayEventStream } from '@/lib/event-stream-relay';

/** An upstream the test writes to */
function source() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancelled = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c), cancel: cancelled });
  const encoder = new TextEncoder();
  return { stream, cancelled, push: (text: string) => controller.enqueue(encoder.encode(text)), end: () => controller.close() };
}
async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    text += decoder.decode(value, { stream: true });
  }
}

describe('relaying an event stream (spec 076)', () => {
  it('passes on what arrives, as it arrives, and ends when the upstream ends', async () => {
    const up = source();
    const onEnd = vi.fn();
    const relayed = relayEventStream(up.stream, { stillAllowed: async () => true, onEnd });
    const reader = relayed.getReader();
    up.push('event: state\ndata: {}\n\n');
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('event: state\ndata: {}\n\n');
    up.push('event: saved\ndata: {"version":2}\n\n');
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('"version":2');
    up.end();
    expect((await reader.read()).done).toBe(true);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ends the stream, saying why, when the person is no longer allowed', async () => {
    vi.useFakeTimers();
    try {
      const up = source();
      const onEnd = vi.fn();
      let allowed = true;
      const relayed = relayEventStream(up.stream, { stillAllowed: async () => allowed, everyMs: 1000, onEnd });
      const all = readAll(relayed);
      up.push('event: state\ndata: {}\n\n');
      await vi.advanceTimersByTimeAsync(1000);
      expect(onEnd).not.toHaveBeenCalled();
      allowed = false;
      await vi.advanceTimersByTimeAsync(1000);
      expect(await all).toBe('event: state\ndata: {}\n\nevent: closed\ndata: {"reason":"access"}\n\n');
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(up.cancelled).toHaveBeenCalled();
      // Nothing more is asked after it ended
      await vi.advanceTimersByTimeAsync(5000);
      expect(onEnd).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes on when the check itself fails, and ends the upstream when the browser leaves', async () => {
    vi.useFakeTimers();
    try {
      const up = source();
      const onEnd = vi.fn();
      const relayed = relayEventStream(up.stream, { stillAllowed: async () => Promise.reject(new Error('database')), everyMs: 1000, onEnd });
      const reader = relayed.getReader();
      up.push('one');
      await vi.advanceTimersByTimeAsync(3000);
      expect(new TextDecoder().decode((await reader.read()).value)).toBe('one');
      expect(onEnd).not.toHaveBeenCalled();
      await reader.cancel();
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(up.cancelled).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
