import { describe, expect, it } from 'vitest';
import { readBodyWithLimit } from '../../src/lib/read-body';

describe('readBodyWithLimit', () => {
  it('rejects when Content-Length exceeds the cap before reading', async () => {
    const req = new Request('http://localhost/api/forms/x', {
      method: 'POST',
      headers: { 'content-length': '1000' },
      body: 'x'.repeat(10),
    });
    const r = await readBodyWithLimit(req, 100);
    expect(r).toEqual({ ok: false, status: 413 });
  });

  it('rejects chunked bodies that grow past the cap', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('a'.repeat(60)));
        controller.enqueue(new TextEncoder().encode('b'.repeat(60)));
        controller.close();
      },
    });
    const req = new Request('http://localhost/api/forms/x', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    const r = await readBodyWithLimit(req, 100);
    expect(r).toEqual({ ok: false, status: 413 });
  });

  it('returns the text when under the cap', async () => {
    const req = new Request('http://localhost/api/forms/x', { method: 'POST', body: '{"a":1}' });
    const r = await readBodyWithLimit(req, 1000);
    expect(r).toEqual({ ok: true, text: '{"a":1}' });
  });
});
