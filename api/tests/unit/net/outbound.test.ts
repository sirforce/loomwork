import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  OutboundRequestError,
  assertOutboundUrlAllowed,
  checkOutboundUrl,
  outboundPolicy,
  outboundRequest,
  parseAllowedHosts,
  type OutboundPolicy,
  type Resolver,
} from '../../../src/shared/net/outbound.js';

const production = (allowed = ''): OutboundPolicy => ({ enforce: true, ...parseAllowedHosts(allowed) });
const development: OutboundPolicy = { enforce: false, ...parseAllowedHosts('') };

const blocked = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof OutboundRequestError ? e.code : `other: ${String(e)}`;
  }
  return 'allowed';
};

describe('outboundPolicy', () => {
  it('enforces only in production and reads OUTBOUND_ALLOWED_HOSTS', () => {
    expect(outboundPolicy({ NODE_ENV: 'production' }).enforce).toBe(true);
    expect(outboundPolicy({ NODE_ENV: 'development' }).enforce).toBe(false);
    expect(outboundPolicy({ NODE_ENV: 'test' }).enforce).toBe(false);
    expect(outboundPolicy({}).enforce).toBe(false);
    const p = outboundPolicy({ NODE_ENV: 'production', OUTBOUND_ALLOWED_HOSTS: ' Site , .railway.internal,10.0.0.0/8, fd12::/16 ,bad host!,' });
    expect(p.hosts).toEqual(['site']);
    expect(p.suffixes).toEqual(['.railway.internal']);
    expect(p.cidrs).toHaveLength(2);
  });
});

describe('checkOutboundUrl (production)', () => {
  it.each([
    'http://127.0.0.1/',
    'http://127.1/',
    'http://2130706433/', // decimal
    'http://0x7f000001/', // hex
    'http://0x7f.0.0.1/',
    'http://017700000001/', // octal
    'http://0177.0.0.1/',
    'http://127.0.0.1./',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://[0:0:0:0:0:ffff:a00:1]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://10.0.0.5:8080/x',
    'http://172.20.1.1/',
    'http://192.168.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[fd00:ec2::254]/',
    'http://[fe80::1]/',
    'http://0.0.0.0:3800/metrics',
    'http://localhost:3800/metrics',
    'http://LOCALHOST/',
    'http://api.localhost/',
    'http://localhost./',
    'https://user:pass@127.0.0.1/',
  ])('refuses %s', (url) => {
    expect(blocked(() => checkOutboundUrl(url, production()))).toBe('BLOCKED');
  });

  it.each(['ftp://example.com/x', 'file:///etc/passwd', 'gopher://example.com/', 'javascript:alert(1)', 'data:text/plain,x', 'not a url', 'http://'])(
    'refuses %s as not http(s)',
    (url) => {
      expect(blocked(() => checkOutboundUrl(url, production()))).toBe('INVALID_URL');
      expect(blocked(() => checkOutboundUrl(url, development))).toBe('INVALID_URL');
    }
  );

  it.each(['https://example.com/hook', 'http://example.com:8080/', 'https://8.8.8.8/', 'https://[2606:4700:4700::1111]/'])('allows %s', (url) => {
    expect(blocked(() => checkOutboundUrl(url, production()))).toBe('allowed');
  });

  it('exempts allow-listed host names, suffixes and ranges', () => {
    const policy = production('site,.railway.internal,10.1.0.0/16,::1');
    expect(blocked(() => checkOutboundUrl('http://site:3000/api/revalidate', policy))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://web.railway.internal/hook', policy))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://10.1.2.3/hook', policy))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://[::1]:3000/', policy))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://10.2.0.1/hook', policy))).toBe('BLOCKED');
    expect(blocked(() => checkOutboundUrl('http://127.0.0.1/', policy))).toBe('BLOCKED');
    // A suffix does not match a look-alike domain
    expect(checkOutboundUrl('http://evilrailway.internal/', policy).exempt).toBe(false);
  });

  it('allows private addresses outside production', () => {
    expect(blocked(() => checkOutboundUrl('http://127.0.0.1:3000/', development))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://localhost:3000/', development))).toBe('allowed');
    expect(blocked(() => checkOutboundUrl('http://10.0.0.5/', development))).toBe('allowed');
  });
});

describe('assertOutboundUrlAllowed', () => {
  const to = (address: string): Resolver => async () => [{ address, family: address.includes(':') ? 6 : 4 }];

  it('refuses a host that resolves to an internal address', async () => {
    await expect(assertOutboundUrlAllowed('https://rebind.example/x', { policy: production(), resolver: to('10.0.0.5') })).rejects.toMatchObject({ code: 'BLOCKED' });
    await expect(assertOutboundUrlAllowed('https://rebind.example/x', { policy: production(), resolver: to('::ffff:169.254.169.254') })).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('refuses when any of several addresses is internal', async () => {
    const resolver: Resolver = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ];
    await expect(assertOutboundUrlAllowed('https://mixed.example/', { policy: production(), resolver })).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('passes public hosts, hosts that do not resolve, and allow-listed hosts', async () => {
    await expect(assertOutboundUrlAllowed('https://ok.example/', { policy: production(), resolver: to('93.184.216.34') })).resolves.toBeUndefined();
    const failing: Resolver = async () => {
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    };
    await expect(assertOutboundUrlAllowed('https://nowhere.example/', { policy: production(), resolver: failing })).resolves.toBeUndefined();
    const never = vi.fn(to('10.0.0.5'));
    await expect(assertOutboundUrlAllowed('http://site:3000/', { policy: production('site'), resolver: never })).resolves.toBeUndefined();
    await expect(assertOutboundUrlAllowed('http://db.internal/', { policy: production('10.0.0.0/8'), resolver: to('10.0.0.5') })).resolves.toBeUndefined();
    expect(never).not.toHaveBeenCalled();
  });

  it('does not resolve outside production', async () => {
    const never = vi.fn(to('10.0.0.5'));
    await expect(assertOutboundUrlAllowed('http://anything.example/', { policy: development, resolver: never })).resolves.toBeUndefined();
    expect(never).not.toHaveBeenCalled();
    await expect(assertOutboundUrlAllowed('ftp://anything.example/', { policy: development })).rejects.toMatchObject({ code: 'INVALID_URL' });
  });
});

describe('outboundRequest', () => {
  let server: http.Server;
  let port: number;
  let hits: Array<{ method: string; url: string; host: string | undefined; body: string }>;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        hits.push({ method: req.method ?? '', url: req.url ?? '', host: req.headers.host, body: Buffer.concat(chunks).toString() });
        const path = (req.url ?? '').split('?')[0];
        if (path === '/ok') {
          res.writeHead(200, { 'content-type': 'text/plain' }).end('hello');
        } else if (path === '/big') {
          res.writeHead(200, { 'content-type': 'application/octet-stream' });
          res.end(Buffer.alloc(200_000, 1));
        } else if (path === '/big-chunked') {
          res.writeHead(200, { 'transfer-encoding': 'chunked' });
          for (let i = 0; i < 20; i++) res.write(Buffer.alloc(10_000, 1));
          res.end();
        } else if (path === '/hang') {
          // never answers
        } else if (path === '/slow-body') {
          res.writeHead(200);
          res.write('start');
        } else if (path === '/redirect') {
          const to = new URL(req.url ?? '', 'http://x').searchParams.get('to') ?? '/ok';
          res.writeHead(302, { location: to }).end();
        } else if (path === '/loop') {
          res.writeHead(302, { location: '/loop' }).end();
        } else {
          res.writeHead(404).end('no');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  beforeEach(() => {
    hits = [];
  });

  const loopback: Resolver = async () => [{ address: '127.0.0.1', family: 4 }];
  /** Production, with this test server's address exempt. */
  const prodLocal = () => production('127.0.0.1/32');

  describe('in production (pinned connection)', () => {
    it('refuses a literal internal address without connecting', async () => {
      await expect(outboundRequest(`http://127.0.0.1:${port}/ok`, { policy: production() })).rejects.toMatchObject({ code: 'BLOCKED' });
      await expect(outboundRequest(`http://2130706433:${port}/ok`, { policy: production() })).rejects.toMatchObject({ code: 'BLOCKED' });
      await expect(outboundRequest(`http://[::ffff:127.0.0.1]:${port}/ok`, { policy: production() })).rejects.toMatchObject({ code: 'BLOCKED' });
      expect(hits).toHaveLength(0);
    });

    it('refuses a host name that resolves to an internal address, without connecting (DNS rebinding)', async () => {
      const resolver = vi.fn(loopback);
      const err = await outboundRequest(`http://rebind.example:${port}/ok`, { policy: production(), resolver }).catch((e) => e);
      expect(err).toBeInstanceOf(OutboundRequestError);
      expect(err.code).toBe('BLOCKED');
      expect(err.message).not.toContain('127.0.0.1');
      expect(resolver).toHaveBeenCalledTimes(1);
      expect(hits).toHaveLength(0);
    });

    it('connects to the address it checked, resolving once', async () => {
      const resolver = vi.fn(loopback);
      const res = await outboundRequest(`http://pinned.example:${port}/ok`, { policy: prodLocal(), resolver });
      expect(res.status).toBe(200);
      expect(res.body.toString()).toBe('hello');
      expect(res.headers['content-type']).toBe('text/plain');
      expect(resolver).toHaveBeenCalledTimes(1);
      expect(hits[0]).toMatchObject({ method: 'GET', url: '/ok', host: `pinned.example:${port}` });
    });

    it('lets an allow-listed host name reach a private address', async () => {
      const res = await outboundRequest(`http://site:${port}/ok`, { policy: production('site'), resolver: loopback });
      expect(res.status).toBe(200);
    });

    it('sends the method, headers and body', async () => {
      const res = await outboundRequest(`http://127.0.0.1:${port}/ok`, {
        policy: prodLocal(),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"a":1}',
      });
      expect(res.status).toBe(200);
      expect(hits[0]).toMatchObject({ method: 'POST', body: '{"a":1}' });
    });

    it('does not follow redirects by default', async () => {
      const res = await outboundRequest(`http://127.0.0.1:${port}/redirect?to=/ok`, { policy: prodLocal() });
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('/ok');
      expect(hits).toHaveLength(1);
    });

    it('follows redirects when asked, checking each hop', async () => {
      const ok = await outboundRequest(`http://127.0.0.1:${port}/redirect?to=/ok`, { policy: prodLocal(), maxRedirects: 3 });
      expect(ok.status).toBe(200);
      expect(ok.url).toBe(`http://127.0.0.1:${port}/ok`);

      hits = [];
      const to = encodeURIComponent(`http://127.0.0.2:${port}/ok`);
      await expect(outboundRequest(`http://127.0.0.1:${port}/redirect?to=${to}`, { policy: prodLocal(), maxRedirects: 3 })).rejects.toMatchObject({ code: 'BLOCKED' });
      expect(hits).toHaveLength(1);

      const meta = encodeURIComponent('http://169.254.169.254/latest/meta-data/');
      await expect(outboundRequest(`http://127.0.0.1:${port}/redirect?to=${meta}`, { policy: prodLocal(), maxRedirects: 3 })).rejects.toMatchObject({ code: 'BLOCKED' });
      const file = encodeURIComponent('file:///etc/passwd');
      await expect(outboundRequest(`http://127.0.0.1:${port}/redirect?to=${file}`, { policy: prodLocal(), maxRedirects: 3 })).rejects.toMatchObject({ code: 'INVALID_URL' });
    });

    it('stops after too many redirects', async () => {
      await expect(outboundRequest(`http://127.0.0.1:${port}/loop`, { policy: prodLocal(), maxRedirects: 2 })).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });
      expect(hits).toHaveLength(3);
    });

    it('refuses to follow redirects for a POST', async () => {
      await expect(outboundRequest(`http://127.0.0.1:${port}/ok`, { policy: prodLocal(), method: 'POST', maxRedirects: 1 })).rejects.toThrow(/GET and HEAD/);
    });

    it('fails a response over the size cap, by Content-Length or while reading', async () => {
      await expect(outboundRequest(`http://127.0.0.1:${port}/big`, { policy: prodLocal(), maxResponseBytes: 1000 })).rejects.toMatchObject({ code: 'TOO_LARGE' });
      await expect(outboundRequest(`http://127.0.0.1:${port}/big-chunked`, { policy: prodLocal(), maxResponseBytes: 15_000 })).rejects.toMatchObject({ code: 'TOO_LARGE' });
      const fits = await outboundRequest(`http://127.0.0.1:${port}/big`, { policy: prodLocal(), maxResponseBytes: 200_000 });
      expect(fits.body.length).toBe(200_000);
    });

    it('can keep only the start of a large response', async () => {
      const res = await outboundRequest(`http://127.0.0.1:${port}/big-chunked`, { policy: prodLocal(), maxResponseBytes: 15_000, onOversize: 'truncate' });
      expect(res.status).toBe(200);
      expect(res.truncated).toBe(true);
      expect(res.body.length).toBe(15_000);
      const none = await outboundRequest(`http://127.0.0.1:${port}/big`, { policy: prodLocal(), maxResponseBytes: 0, onOversize: 'truncate' });
      expect(none.status).toBe(200);
      expect(none.body.length).toBe(0);
    });

    it('times out a server that never answers, and one that stalls in the body', async () => {
      const started = Date.now();
      await expect(outboundRequest(`http://127.0.0.1:${port}/hang`, { policy: prodLocal(), timeoutMs: 150 })).rejects.toMatchObject({ code: 'TIMEOUT' });
      await expect(outboundRequest(`http://127.0.0.1:${port}/slow-body`, { policy: prodLocal(), timeoutMs: 150 })).rejects.toMatchObject({ code: 'TIMEOUT' });
      expect(Date.now() - started).toBeLessThan(3000);
    });

    it('passes network errors through', async () => {
      const closed = http.createServer();
      await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
      const closedPort = (closed.address() as AddressInfo).port;
      await new Promise((resolve) => closed.close(resolve));
      const err = await outboundRequest(`http://127.0.0.1:${closedPort}/`, { policy: prodLocal() }).catch((e) => e);
      expect(err).not.toBeInstanceOf(OutboundRequestError);
      expect(err.code).toBe('ECONNREFUSED');
    });
  });

  describe('outside production', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('reaches private addresses', async () => {
      const res = await outboundRequest(`http://127.0.0.1:${port}/ok`, { policy: development });
      expect(res.status).toBe(200);
      expect(res.body.toString()).toBe('hello');
    });

    it('still refuses other schemes, does not follow redirects by default, and re-checks hops when following', async () => {
      await expect(outboundRequest('file:///etc/passwd', { policy: development })).rejects.toMatchObject({ code: 'INVALID_URL' });
      const res = await outboundRequest(`http://127.0.0.1:${port}/redirect?to=/ok`, { policy: development });
      expect(res.status).toBe(302);
      const followed = await outboundRequest(`http://127.0.0.1:${port}/redirect?to=/ok`, { policy: development, maxRedirects: 2 });
      expect(followed.status).toBe(200);
      const file = encodeURIComponent('file:///etc/passwd');
      await expect(outboundRequest(`http://127.0.0.1:${port}/redirect?to=${file}`, { policy: development, maxRedirects: 2 })).rejects.toMatchObject({ code: 'INVALID_URL' });
    });

    it('keeps the size cap and the timeout', async () => {
      await expect(outboundRequest(`http://127.0.0.1:${port}/big`, { policy: development, maxResponseBytes: 1000 })).rejects.toMatchObject({ code: 'TOO_LARGE' });
      await expect(outboundRequest(`http://127.0.0.1:${port}/big-chunked`, { policy: development, maxResponseBytes: 15_000 })).rejects.toMatchObject({ code: 'TOO_LARGE' });
      const cut = await outboundRequest(`http://127.0.0.1:${port}/big-chunked`, { policy: development, maxResponseBytes: 15_000, onOversize: 'truncate' });
      expect(cut.body.length).toBe(15_000);
      await expect(outboundRequest(`http://127.0.0.1:${port}/hang`, { policy: development, timeoutMs: 150 })).rejects.toMatchObject({ code: 'TIMEOUT' });
      await expect(outboundRequest(`http://127.0.0.1:${port}/slow-body`, { policy: development, timeoutMs: 150 })).rejects.toMatchObject({ code: 'TIMEOUT' });
    });

    it('goes through the global fetch (which tests replace), with redirects off', async () => {
      const stub = vi.fn().mockResolvedValue({ status: 204 });
      vi.stubGlobal('fetch', stub);
      const res = await outboundRequest('https://hooks.test/in', { policy: development, method: 'POST', headers: { 'X-A': '1' }, body: '{}' });
      expect(res.status).toBe(204);
      expect(stub).toHaveBeenCalledWith('https://hooks.test/in', expect.objectContaining({ method: 'POST', headers: { 'X-A': '1' }, body: '{}', redirect: 'manual' }));
    });

    it('never uses fetch in production', async () => {
      const stub = vi.fn().mockResolvedValue({ status: 204 });
      vi.stubGlobal('fetch', stub);
      const res = await outboundRequest(`http://127.0.0.1:${port}/ok`, { policy: prodLocal(), fetch: stub });
      expect(res.status).toBe(200);
      expect(stub).not.toHaveBeenCalled();
    });
  });
});
