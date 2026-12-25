import type { PrismaClient } from '../src/generated/prisma/client';
import { hasNewMigrations } from '../src/new-migrations';
import { createTestDatabase } from './test-database';

// The live site starts faster when it can skip the migrations, but skipping one
// that is needed would break it.
describe('hasNewMigrations (e2e)', () => {
  let url: string;
  let prisma: PrismaClient;

  beforeAll(async () => {
    ({ url, prisma } = await createTestDatabase('migrations'));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('is false when every migration is in', async () => {
    expect(await hasNewMigrations(url)).toBe(false);
  });

  it('is true when one stopped halfway', async () => {
    await prisma.$executeRaw`
      UPDATE _prisma_migrations SET finished_at = NULL
      WHERE migration_name LIKE '%_heavy_items'`;
    expect(await hasNewMigrations(url)).toBe(true);
  });

  it('is true when one is missing', async () => {
    await prisma.$executeRaw`
      DELETE FROM _prisma_migrations WHERE finished_at IS NULL`;
    expect(await hasNewMigrations(url)).toBe(true);
  });

  it('is true for an empty database', async () => {
    await prisma.$executeRaw`DROP TABLE _prisma_migrations`;
    expect(await hasNewMigrations(url)).toBe(true);
  });

  it('fails when the database does not answer', async () => {
    await expect(
      hasNewMigrations('postgresql://nobody@127.0.0.1:1/none'),
    ).rejects.toThrow();
  });
});
