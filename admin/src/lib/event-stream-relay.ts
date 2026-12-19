/**
 * Relays a server-sent event stream from the content API to the browser (spec 076: who is editing an item).
 *
 * The person was allowed in when the stream was opened. They may stop being a member, or lose their role, while
 * it is open: `stillAllowed` is asked again every `everyMs`, and a "no" ends the stream with a `closed` event.
 * When the browser goes away the upstream request is ended too.
 */
export function relayEventStream(
  upstream: ReadableStream<Uint8Array>,
  options: { stillAllowed: () => Promise<boolean>; everyMs?: number; onEnd?: () => void }
): ReadableStream<Uint8Array> {
  const reader = upstream.getReader();
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    clearInterval(timer);
    void reader.cancel().catch(() => undefined);
    options.onEnd?.();
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        options.stillAllowed().then(
          (allowed) => {
            if (allowed || over) return;
            try {
              controller.enqueue(encoder.encode('event: closed\ndata: {"reason":"access"}\n\n'));
              controller.close();
            } catch {
              // Already closed
            }
            finish();
          },
          // The check itself failed (the database, say): the stream goes on; the next heartbeat is checked anyway
          () => undefined
        );
      }, options.everyMs ?? 15_000);
      (timer as { unref?: () => void }).unref?.();
    },
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (over) return;
        if (done) {
          controller.close();
          finish();
        } else {
          controller.enqueue(value);
        }
      } catch {
        if (!over) {
          try {
            controller.close();
          } catch {
            // Already closed
          }
          finish();
        }
      }
    },
    cancel() {
      finish();
    },
  });
}
