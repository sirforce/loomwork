import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { HOOK_CONTRACT_VERSION, HOOK_EVENTS, verifyHookSignature } from '../src/index.js';

const SECRET = 'lwh_test-secret';
const body = JSON.stringify({ contract: 1, event: 'content:page:before_publish', payload: { target: { slug: 'home' } } });
const NOW = 1_800_000_000_000;
const sign = (raw: string, seconds: number, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(`${seconds}.${raw}`).digest('hex')}`;
const headers = (seconds = NOW / 1000, signature = sign(body, seconds)) => ({ 'X-Loomwork-Timestamp': String(seconds), 'X-Loomwork-Signature': signature });

describe('the hook contract in the client package', () => {
  it('is version 1 with 38 events', () => {
    expect(HOOK_CONTRACT_VERSION).toBe(1);
    expect(HOOK_EVENTS).toHaveLength(38);
    expect(HOOK_EVENTS).toContain('content:collection_item:after_unpublish');
    expect(HOOK_EVENTS).toContain('forms:step:before_run');
  });
});

describe('verifyHookSignature', () => {
  it('accepts a request signed with the secret, from plain headers or a Headers object', async () => {
    expect(await verifyHookSignature(body, headers(), SECRET, { now: NOW })).toBe(true);
    expect(await verifyHookSignature(body, new Headers(headers()), SECRET, { now: NOW })).toBe(true);
    // Lower-case names, as Node gives them
    expect(await verifyHookSignature(body, { 'x-loomwork-timestamp': String(NOW / 1000), 'x-loomwork-signature': sign(body, NOW / 1000) }, SECRET, { now: NOW })).toBe(true);
  });

  it('refuses a wrong secret, a changed body, a changed timestamp and a missing header', async () => {
    expect(await verifyHookSignature(body, headers(), 'lwh_other', { now: NOW })).toBe(false);
    expect(await verifyHookSignature(`${body} `, headers(), SECRET, { now: NOW })).toBe(false);
    expect(await verifyHookSignature(body, headers(NOW / 1000 + 1, sign(body, NOW / 1000)), SECRET, { now: NOW })).toBe(false);
    expect(await verifyHookSignature(body, {}, SECRET, { now: NOW })).toBe(false);
    expect(await verifyHookSignature(body, { 'X-Loomwork-Signature': sign(body, NOW / 1000) }, SECRET, { now: NOW })).toBe(false);
    expect(await verifyHookSignature(body, headers(), '', { now: NOW })).toBe(false);
    for (const stamp of ['soon', '-5', '1e9', '']) expect(await verifyHookSignature(body, { 'X-Loomwork-Timestamp': stamp, 'X-Loomwork-Signature': 'sha256=00' }, SECRET, { now: NOW })).toBe(false);
  });

  it('refuses a replay: a correctly signed request more than five minutes old, or from the future', async () => {
    expect(await verifyHookSignature(body, headers(), SECRET, { now: NOW + 299_000 })).toBe(true);
    expect(await verifyHookSignature(body, headers(), SECRET, { now: NOW + 301_000 })).toBe(false);
    expect(await verifyHookSignature(body, headers(), SECRET, { now: NOW - 301_000 })).toBe(false);
    // A shorter window when asked for
    expect(await verifyHookSignature(body, headers(), SECRET, { now: NOW + 61_000, toleranceSeconds: 60 })).toBe(false);
  });
});
