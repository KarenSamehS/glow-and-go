/**
 * Fills the app on this computer with made-up orders. With "--record <file>" it
 * also saves what the public demo shows. See "The demo" in docs/guide.md.
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { callAsOwner, fillDemo } from './fill-demo';
import { recordDemo } from './record-demo';

const API = 'http://localhost:3000';
// The login from docker-compose.yml. The live site has another one, so this
// stops here if DATABASE_URL or the API is ever not the local one.
const LOGIN = { email: 'admin@example.com', password: 'glow_local_only' };

async function run(): Promise<void> {
  const [option, file] = process.argv.slice(2);
  if (option !== undefined && (option !== '--record' || !file)) {
    throw new Error('Use it alone, or with: --record <file>');
  }
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', 'postgres'].includes(url.hostname)) {
    throw new Error('The demo data is only for a database on this computer.');
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
  try {
    const admin = await callAsOwner(API, LOGIN);
    await fillDemo(prisma, API, admin);
    console.log('Ten made-up orders were added.');
    if (file) {
      writeFileSync(
        file,
        `${JSON.stringify(await recordDemo(admin), null, 2)}\n`,
      );
      console.log(`Recorded in ${file}.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
