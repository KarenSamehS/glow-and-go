/**
 * Starts the live site: brings the database up to date, then runs the server.
 *
 * If a step fails the server does not start, so the host keeps the version that
 * was running.
 */
import { execFileSync } from 'node:child_process';
import { hasNewMigrations } from './new-migrations';
import { addStartingData } from './starting-data';

async function start() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set.');
  if (await hasNewMigrations(databaseUrl)) {
    execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'], {
      stdio: 'inherit',
    });
  }
  await addStartingData();
  await import('./main.js');
}

start().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
