import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WEBHOOK_EVENT_GROUPS, WEBHOOK_EVENTS } from '@/lib/webhook-events';

/** The events the API accepts, read from its type union so the two lists can't drift apart. */
function apiEvents(): string[] {
  const src = readFileSync(join(__dirname, '../../../../api/src/modules/webhooks/webhooks.types.ts'), 'utf8');
  const union = src.slice(src.indexOf('export type WebhookEventString'), src.indexOf(';', src.indexOf('export type WebhookEventString')));
  return [...union.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]!);
}

describe('webhook events offered in the Admin UI', () => {
  it('offers every event the API accepts, and nothing else', () => {
    expect(WEBHOOK_EVENTS.map((e) => e.value).sort()).toEqual(apiEvents().sort());
  });

  it('includes the form submission events', () => {
    const values = WEBHOOK_EVENTS.map((e) => e.value);
    expect(values).toContain('form.submission.created');
    expect(values).toContain('form.submission.updated');
  });

  it('groups events by area, each with a label', () => {
    expect(WEBHOOK_EVENT_GROUPS.map((g) => g.label)).toEqual(['Pages', 'Posts', 'Collections', 'Media', 'Review workflow', 'Forms', 'Orders', 'Environments', 'Review notes']);
    for (const g of WEBHOOK_EVENT_GROUPS) for (const e of g.events) expect(e.label.length).toBeGreaterThan(0);
  });
});
