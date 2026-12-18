/**
 * The events each provider card tells people to subscribe to are the ones the API handles. The page left two
 * Stripe events out once (the async payment ones), and endpoints were set up without them.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROVIDERS } from '@/lib/commerce/providers';

/** The API's list, read from its source so the two cannot drift apart. */
function apiEvents(): Record<string, string[]> {
  const src = readFileSync(join(__dirname, '../../../../api/src/modules/commerce/credentials.ts'), 'utf8');
  const start = src.indexOf('export const WEBHOOK_EVENTS');
  const block = src.slice(start, src.indexOf('};', start));
  return Object.fromEntries([...block.matchAll(/^\s*(\w+): \[(.*)\],$/gm)].map((m) => [m[1]!, [...m[2]!.matchAll(/'([^']+)'/g)].map((e) => e[1]!)]));
}

describe('provider webhook events', () => {
  it('the Admin lists exactly what the API expects, for every provider', () => {
    const api = apiEvents();
    expect(Object.keys(api).sort()).toEqual(Object.keys(PROVIDERS).sort());
    for (const [id, info] of Object.entries(PROVIDERS)) expect({ [id]: info.webhookEvents }).toEqual({ [id]: api[id] });
  });
});
