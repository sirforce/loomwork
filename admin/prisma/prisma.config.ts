import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 configuration. At runtime the app connects through the pg adapter
// (src/lib/db.ts); migrations and other CLI commands use the URL below.
export default defineConfig({
  schema: path.join(__dirname, 'schema.prisma'),
  migrations: {
    path: path.join(__dirname, 'migrations'),
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
