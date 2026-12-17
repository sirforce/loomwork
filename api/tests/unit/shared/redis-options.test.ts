import { describe, it, expect } from 'vitest';
import { redisOptionsFromUrl } from '../../../src/shared/redis/options.js';

describe('redisOptionsFromUrl', () => {
  it('reads host, port and password', () => {
    expect(redisOptionsFromUrl('redis://:s3cret@cache:6380')).toEqual({ host: 'cache', port: 6380, password: 's3cret', family: 0 });
  });

  it('defaults the port and omits empty credentials', () => {
    expect(redisOptionsFromUrl('redis://localhost')).toEqual({ host: 'localhost', port: 6379, family: 0 });
  });

  it('supports ACL usernames and URL-encoded passwords', () => {
    expect(redisOptionsFromUrl('redis://app:p%40ss%2Fword@cache:6379')).toMatchObject({ username: 'app', password: 'p@ss/word' });
  });

  it('turns on TLS for rediss://', () => {
    expect(redisOptionsFromUrl('rediss://cache.example:6380')).toMatchObject({ host: 'cache.example', tls: { servername: 'cache.example' } });
  });

  it('selects a database number from the path', () => {
    expect(redisOptionsFromUrl('redis://localhost:6379/3')).toMatchObject({ db: 3 });
  });

  it('accepts IPv6 hosts and resolves both address families', () => {
    expect(redisOptionsFromUrl('redis://[fdaa::3]:6379')).toMatchObject({ host: 'fdaa::3', family: 0 });
  });
});
