/**
 * ioredis / BullMQ connection options from a REDIS_URL.
 *
 * Supports redis:// and rediss:// (TLS), ACL usernames, URL-encoded passwords,
 * a database number in the path, and IPv6 hosts. `family: 0` resolves both
 * IPv4 and IPv6, which private networks on some platforms (IPv6-only) need.
 */
export interface RedisConnectionOptions {
  host: string;
  port: number;
  family: 0;
  username?: string;
  password?: string;
  db?: number;
  tls?: { servername: string };
}

export function redisOptionsFromUrl(redisUrl: string): RedisConnectionOptions {
  const url = new URL(redisUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const db = url.pathname.replace(/^\//, '');
  return {
    host,
    port: parseInt(url.port || '6379', 10),
    family: 0,
    ...(url.username && { username: decodeURIComponent(url.username) }),
    ...(url.password && { password: decodeURIComponent(url.password) }),
    ...(db && /^\d+$/.test(db) && { db: parseInt(db, 10) }),
    ...(url.protocol === 'rediss:' && { tls: { servername: host } }),
  };
}
