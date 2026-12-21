import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    // Prisma's env() helper would stop "prisma generate" when this is not set,
    // and generating the client does not need a database.
    url: process.env.DATABASE_URL ?? '',
  },
});
