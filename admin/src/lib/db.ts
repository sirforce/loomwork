import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  // Reuse pool in development to prevent connection exhaustion
  const pool = globalThis.__pgPool ?? new Pool({ connectionString });
  if (process.env.NODE_ENV === 'development') {
    globalThis.__pgPool = pool;
  }

  // Query logging is for development only (PRISMA_LOG_QUERIES=true|false overrides)
  const logQueries = process.env.PRISMA_LOG_QUERIES
    ? process.env.PRISMA_LOG_QUERIES === 'true'
    : process.env.NODE_ENV === 'development';

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: [
      ...(logQueries ? [{ level: 'query' as const, emit: 'stdout' as const }] : []),
      { level: 'error', emit: 'stdout' },
      { level: 'warn', emit: 'stdout' },
      { level: 'info', emit: 'stdout' },
    ],
  });
}

// Use global variable in development to prevent multiple instances during hot reload
export const prisma: PrismaClient = globalThis.__prisma ?? createPrismaClient();

if (process.env.NODE_ENV === 'development') {
  globalThis.__prisma = prisma;
}
