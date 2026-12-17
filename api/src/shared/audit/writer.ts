/**
 * Buffered audit writer (spec 056): events are queued in memory and written in
 * batches, so recording never blocks or fails a request. Write errors are
 * logged, not thrown.
 */
import type { AuditEventInput } from './types.js';
import { sanitizeMetadata } from './metadata.js';

export interface AuditSink {
  write(events: AuditEventInput[]): Promise<void>;
}

export interface AuditWriterOptions {
  sink: AuditSink;
  maxBatch?: number;
  flushIntervalMs?: number;
  /** Oldest events are dropped past this many queued (the store is down) */
  maxQueue?: number;
  onError?: (error: unknown, dropped: number) => void;
}

function defaultOnError(error: unknown, dropped: number): void {
  console.error(`[audit] failed to write ${dropped} audit event(s):`, error instanceof Error ? error.message : error);
}

export class AuditWriter {
  private queue: AuditEventInput[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> = Promise.resolve();
  private readonly sink: AuditSink;
  private readonly maxBatch: number;
  private readonly flushIntervalMs: number;
  private readonly maxQueue: number;
  private readonly onError: (error: unknown, dropped: number) => void;

  constructor(options: AuditWriterOptions) {
    this.sink = options.sink;
    this.maxBatch = options.maxBatch ?? 100;
    this.flushIntervalMs = options.flushIntervalMs ?? 250;
    this.maxQueue = options.maxQueue ?? 10_000;
    this.onError = options.onError ?? defaultOnError;
  }

  record(event: AuditEventInput): void {
    this.queue.push({ ...event, timestamp: event.timestamp ?? new Date(), outcome: event.outcome ?? 'success' });
    if (this.queue.length > this.maxQueue) {
      const dropped = this.queue.splice(0, this.queue.length - this.maxQueue);
      this.onError(new Error('audit queue full'), dropped.length);
    }
    if (this.queue.length >= this.maxBatch) void this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), this.flushIntervalMs);
      this.timer.unref?.();
    }
  }

  /** Write everything queued so far. Never rejects. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flushing = this.flushing.then(async () => {
      while (this.queue.length) {
        const batch = this.queue.splice(0, this.maxBatch);
        try {
          await this.sink.write(batch);
        } catch (error) {
          this.onError(error, batch.length);
        }
      }
    });
    return this.flushing;
  }

  async close(): Promise<void> {
    await this.flush();
  }
}

/** Writes to the AuditEvent table of the content database. */
export const prismaAuditSink: AuditSink = {
  async write(events) {
    // Loaded on first write, so importing the writer never opens a database client
    const { prisma } = await import('../database/client.js');
    const delegate = (prisma as { auditEvent?: typeof prisma.auditEvent }).auditEvent;
    if (!delegate) return; // a stubbed client (unit tests)
    await delegate.createMany({ data: events.map(toRow) });
  },
};

export function toRow(event: AuditEventInput) {
  return {
    organizationId: event.organizationId ?? null,
    timestamp: event.timestamp ?? new Date(),
    actorType: event.actorType,
    actorId: event.actorId ?? null,
    actorLabel: event.actorLabel ?? null,
    action: event.action,
    outcome: event.outcome ?? 'success',
    resourceType: event.resourceType ?? null,
    resourceId: event.resourceId ?? null,
    resourceName: event.resourceName ?? null,
    method: event.method ?? null,
    path: event.path ?? null,
    status: event.status ?? null,
    requestId: event.requestId ?? null,
    ip: event.ip ?? null,
    userAgent: event.userAgent ? event.userAgent.slice(0, 500) : null,
    metadata: sanitizeMetadata(event.metadata) as object,
  };
}

let current: AuditWriter | null = null;

export function getAuditWriter(): AuditWriter {
  if (!current) current = new AuditWriter({ sink: prismaAuditSink });
  return current;
}

/** Replace the process-wide writer (tests). */
export function setAuditWriter(writer: AuditWriter | null): void {
  current = writer;
}

/**
 * Record an event from anywhere (routes, jobs, services). Background work uses
 * actorType "system".
 */
export function recordAuditEvent(event: AuditEventInput): void {
  getAuditWriter().record(event);
}
