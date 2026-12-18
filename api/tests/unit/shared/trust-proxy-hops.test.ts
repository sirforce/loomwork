import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { trustProxySetting } from '../../../src/app.js';

/**
 * Fastify 5 ignores a numeric trustProxy (a client that connects directly could forge X-Forwarded-For). The API
 * keeps hop counts, applied only when the nearest peer is a private address (the platform's gateway).
 */
describe('TRUST_PROXY as a hop count', () => {
  const ipSeenBy = async (setting: string, remoteAddress: string, xff?: string) => {
    const app = Fastify({ trustProxy: trustProxySetting(setting, 'production') as never });
    app.get('/', async (r) => ({ ip: r.ip }));
    await app.ready();
    const res = await app.inject({ url: '/', remoteAddress, headers: xff ? { 'x-forwarded-for': xff } : {} });
    await app.close();
    return res.json().ip as string;
  };

  it('two hops behind a private gateway: the address two from the right', async () => {
    expect(await ipSeenBy('2', '::ffff:100.64.0.3', '203.0.113.7, 152.233.30.1')).toBe('203.0.113.7');
    expect(await ipSeenBy('2', '10.0.0.4', '203.0.113.7, 152.233.30.1')).toBe('203.0.113.7');
    expect(await ipSeenBy('2', 'fd12:1::4', '2001:db8::9, 152.233.30.1')).toBe('2001:db8::9');
  });

  it('a client cannot push a forged address in from the left', async () => {
    expect(await ipSeenBy('2', '::ffff:100.64.0.3', '1.2.3.4, 203.0.113.7, 152.233.30.1')).toBe('203.0.113.7');
    expect(await ipSeenBy('1', '10.0.0.4', '1.2.3.4, 203.0.113.7')).toBe('203.0.113.7');
  });

  it('one hop: the address the gateway added', async () => {
    expect(await ipSeenBy('1', '10.0.0.4', '203.0.113.7')).toBe('203.0.113.7');
  });

  it('a peer that connects directly from a public address is not trusted at all', async () => {
    expect(await ipSeenBy('2', '198.51.100.20', '203.0.113.7, 152.233.30.1')).toBe('198.51.100.20');
    expect(await ipSeenBy('2', '::ffff:198.51.100.20', '203.0.113.7, 152.233.30.1')).toBe('::ffff:198.51.100.20');
  });

  it('with no forwarded header the peer is the caller', async () => {
    expect(await ipSeenBy('2', '10.0.0.4')).toBe('10.0.0.4');
  });

  it('a list of addresses still works as before', async () => {
    expect(await ipSeenBy('100.64.0.0/10, 152.233.0.0/16', '100.64.0.3', '203.0.113.7, 152.233.30.1')).toBe('203.0.113.7');
  });
});
