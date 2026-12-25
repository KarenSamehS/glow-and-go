import { readdirSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

const MIGRATIONS_FOLDER = 'prisma/migrations';

/**
 * Whether "prisma migrate deploy" has anything to do.
 *
 * On a free server that command takes many seconds, and the live site starts
 * again whenever a visitor wakes it. One query answers this much sooner. If in
 * doubt it says yes, because running the command for nothing is harmless.
 */
export async function hasNewMigrations(databaseUrl: string): Promise<boolean> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  try {
    const [{ exists }] = await prisma.$queryRaw<[{ exists: boolean }]>`
      SELECT to_regclass('_prisma_migrations') IS NOT NULL AS exists`;
    if (!exists) return true;
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT migration_name AS name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const finished = new Set(rows.map(({ name }) => name));
    return readdirSync(MIGRATIONS_FOLDER, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .some(({ name }) => !finished.has(name));
  } finally {
    await prisma.$disconnect();
  }
}
