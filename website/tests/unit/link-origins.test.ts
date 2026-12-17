import { describe, expect, it } from 'vitest';
import { parseLinkOrigins, rewriteOrigin } from '../../src/lib/link-origins';

describe('link origins (local review: public demo hosts → localhost ports)', () => {
  const map = parseLinkOrigins('coffee.loomwork.link=http://localhost:4509, dj.loomwork.link=http://localhost:4506,bad,x=ftp://y');

  it('parses host=origin pairs and ignores malformed ones', () => {
    expect(map).toEqual(new Map([['coffee.loomwork.link', 'http://localhost:4509'], ['dj.loomwork.link', 'http://localhost:4506']]));
    expect(parseLinkOrigins(undefined).size).toBe(0);
  });

  it('rewrites a mapped host, keeping path, query and hash', () => {
    expect(rewriteOrigin('https://coffee.loomwork.link', map)).toBe('http://localhost:4509/');
    expect(rewriteOrigin('https://dj.loomwork.link/gigs?x=1#a', map)).toBe('http://localhost:4506/gigs?x=1#a');
  });

  it('leaves other URLs alone', () => {
    expect(rewriteOrigin('https://travel.loomwork.link/', map)).toBe('https://travel.loomwork.link/');
    expect(rewriteOrigin('/demos/', map)).toBe('/demos/');
    expect(rewriteOrigin('https://coffee.loomwork.link', new Map())).toBe('https://coffee.loomwork.link');
  });
});
