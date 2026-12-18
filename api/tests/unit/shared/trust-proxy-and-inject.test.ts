import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { trustProxySetting } from '../../../src/app.js';
import { injectFetch } from '../../../src/modules/mcp/mcp.routes.js';
import { rateStoreKind } from '../../../src/shared/rate-limit/store.js';

describe('trustProxySetting', () => {
  it('reads a hop count, a list, or nothing', () => {
    expect(typeof trustProxySetting('2', 'production')).toBe('function');
    expect(trustProxySetting('0', 'production')).toBeUndefined();
    expect(trustProxySetting('10.0.0.0/8, 192.0.2.1', 'production')).toBe('10.0.0.0/8, 192.0.2.1');
    expect(trustProxySetting(undefined, 'production')).toBeUndefined();
    expect(trustProxySetting('false', 'production')).toBeUndefined();
  });

  it('refuses "true" in production: trusting every hop lets a caller choose its own address', () => {
    expect(() => trustProxySetting('true', 'production')).toThrow(/TRUST_PROXY/);
    expect(trustProxySetting('true', 'development')).toBe(true);
    expect(trustProxySetting('true', 'test')).toBe(true);
  });
});

describe('injectFetch', () => {
  it("gives the MCP server's in-process calls the outer caller's address, so they share its rate limit", async () => {
    const app = Fastify();
    app.get('/ip', async (req) => ({ ip: req.ip }));
    await app.ready();
    const outer = await injectFetch(app, '203.0.113.5')('http://loomwork.internal/ip');
    expect(await outer.json()).toEqual({ ip: '203.0.113.5' });
    const none = await injectFetch(app)('http://loomwork.internal/ip');
    expect(await none.json()).toEqual({ ip: '127.0.0.1' });
    await app.close();
  });
});

describe('rateStoreKind', () => {
  it('is Redis in production and memory elsewhere, unless RATE_LIMIT_STORE says otherwise', () => {
    expect(rateStoreKind({ NODE_ENV: 'production' })).toBe('redis');
    expect(rateStoreKind({ NODE_ENV: 'test' })).toBe('memory');
    expect(rateStoreKind({ NODE_ENV: 'development' })).toBe('memory');
    expect(rateStoreKind({ NODE_ENV: 'production', RATE_LIMIT_STORE: 'memory' })).toBe('memory');
    expect(rateStoreKind({ NODE_ENV: 'development', RATE_LIMIT_STORE: 'redis' })).toBe('redis');
    expect(rateStoreKind({ NODE_ENV: 'production', RATE_LIMIT_STORE: 'nonsense' })).toBe('redis');
  });
});
