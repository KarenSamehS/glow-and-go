/**
 * Puts the starting data in the database: the admin account, the first
 * exchange rate and the settings.
 *
 * It only adds what is missing. Running it again never changes a password,
 * a rate or a setting that is already there.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { hash } from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client';

const FIRST_AED_TO_EGP = '16.5';
const MIN_PASSWORD_LENGTH = 12;

// The InstaPay address is left out on purpose: it is not in the approved
// documents, and it must never be guessed. It is added as "instapay_address".
const STARTING_SETTINGS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  quote_hours: '24',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See api/.env.example.`);
  return value;
}

/** Returns the id of the admin account, creating it if there is none. */
async function seedAdmin(prisma: PrismaClient): Promise<number> {
  const existing = await prisma.adminUser.findFirst({ orderBy: { id: 'asc' } });
  if (existing) {
    console.log('Admin account: already there, not changed.');
    return existing.id;
  }

  const email = requireEnv('ADMIN_EMAIL').trim().toLowerCase();
  const password = requireEnv('ADMIN_PASSWORD');
  if (!email.includes('@')) {
    throw new Error('ADMIN_EMAIL is not an email address.');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `ADMIN_PASSWORD needs at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
  }
  const admin = await prisma.adminUser.create({
    data: { email, passwordHash: await hash(password) },
  });
  console.log('Admin account: created.');
  return admin.id;
}

async function seedExchangeRate(prisma: PrismaClient, adminId: number) {
  if ((await prisma.exchangeRate.count()) > 0) {
    console.log('Exchange rate: already there, not changed.');
    return;
  }
  await prisma.exchangeRate.create({
    data: { aedToEgp: FIRST_AED_TO_EGP, setById: adminId },
  });
  console.log(`Exchange rate: set to ${FIRST_AED_TO_EGP}.`);
}

async function seedSettings(prisma: PrismaClient) {
  const { count } = await prisma.setting.createMany({
    data: Object.entries(STARTING_SETTINGS).map(([key, value]) => ({
      key,
      value,
    })),
    skipDuplicates: true,
  });
  console.log(`Settings: ${count} added.`);
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: requireEnv('DATABASE_URL') }),
  });
  try {
    const adminId = await seedAdmin(prisma);
    await seedExchangeRate(prisma, adminId);
    await seedSettings(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
