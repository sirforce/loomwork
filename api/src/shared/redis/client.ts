import { Redis } from 'ioredis';
import { loadEnv } from '../../config/env.js';
import { redisOptionsFromUrl } from './options.js';

declare global {
  // eslint-disable-next-line no-var
  var __redis: Redis | undefined;
}

function createRedisClient(): Redis {
  const env = loadEnv();
  const redis = new Redis({
    ...redisOptionsFromUrl(env.REDIS_URL),
    maxRetriesPerRequest: null,
    lazyConnect: true,
  });

  return redis;
}

// Use global variable in development to prevent multiple instances during hot reload
export const redis: Redis =
  globalThis.__redis ?? createRedisClient();

const env = loadEnv();
if (env.NODE_ENV === 'development') {
  globalThis.__redis = redis;
}

export async function connectRedis(): Promise<void> {
  if (redis.status === 'ready') {
    return;
  }
  await redis.connect();
}

export async function disconnectRedis(): Promise<void> {
  if (redis.status !== 'ready') {
    return;
  }
  await redis.quit();
}

export async function checkRedisConnection(): Promise<boolean> {
  try {
    const result = await redis.ping();
    return result === 'PONG';
  } catch {
    return false;
  }
}
