import { PrismaClient } from '@prisma/client';
import { getConfig } from '../../config/index.js';

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

function createPrismaClient(): PrismaClient {
  const config = getConfig();

  const prisma = new PrismaClient({
    datasourceUrl: config.database.url,
    log: config.isDevelopment
      ? ['query', 'info', 'warn', 'error']
      : ['error'],
  });

  return prisma;
}

// Use global variable in development to prevent multiple instances during hot reload
export const prisma: PrismaClient =
  globalThis.__prisma ?? createPrismaClient();

if (getConfig().isDevelopment) {
  globalThis.__prisma = prisma;
}

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
