import { execFileSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const serverUrl =
  process.env.TEST_DATABASE_SERVER_URL ??
  'postgresql://glow:glow_local_only@localhost:5432';

function connect(url: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

/**
 * Makes a new, empty database with every migration applied.
 *
 * Each test file uses its own name, so files can run at the same time. An
 * earlier database of that name is deleted. Names always start with
 * "glow_and_go_test_", so this never touches the one you work with.
 */
export async function createTestDatabase(
  name:
    | 'rules'
    | 'seed'
    | 'exchange_rates'
    | 'orders'
    | 'auth'
    | 'admin_orders'
    | 'order_changes'
    | 'batches'
    | 'batch_costs'
    | 'cart_orders'
    | 'added_orders'
    | 'payments'
    | 'alerts'
    | 'settings'
    | 'migrations'
    | 'demo'
    | 'help',
) {
  const database = `glow_and_go_test_${name}`;
  const server = connect(new URL('/postgres', serverUrl).href);
  try {
    await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}"`);
  } finally {
    await server.$disconnect();
  }

  // This also creates the database, because it no longer exists.
  const url = new URL(`/${database}`, serverUrl).href;
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  return { url, prisma: connect(url) };
}
