import { PrismaPg } from '@prisma/adapter-pg';
import { hash, verify } from 'argon2';
import { PrismaClient, type AdminUser } from './generated/prisma/client';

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

/** Never puts the password itself in the error, because hosts keep logs. */
function checkPassword(name: string, password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `${name} needs at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
  }
  // Easy to copy by accident, and then the right password would be refused.
  if (password !== password.trim()) {
    throw new Error(`${name} starts or ends with a space or a line break.`);
  }
}

/**
 * Changes a forgotten password. Only someone who can change the live server's
 * settings can do this. It ends every login, in case someone else had the old
 * password. If the value is still there at the next start, nothing happens.
 */
async function resetPassword(
  prisma: PrismaClient,
  admin: AdminUser,
  password: string,
) {
  checkPassword('NEW_ADMIN_PASSWORD', password);
  if (await verify(admin.passwordHash, password)) {
    console.log(
      'Admin password: already changed. NEW_ADMIN_PASSWORD can be removed.',
    );
    return;
  }
  await prisma.$transaction([
    prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash: await hash(password) },
    }),
    prisma.adminSession.updateMany({
      where: { adminId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  console.log('Admin password: changed, and every login ended.');
}

/** Returns the id of the admin account, creating it if there is none. */
async function seedAdmin(prisma: PrismaClient): Promise<number> {
  const existing = await prisma.adminUser.findFirst({ orderBy: { id: 'asc' } });
  if (existing) {
    const newPassword = process.env.NEW_ADMIN_PASSWORD;
    if (newPassword) await resetPassword(prisma, existing, newPassword);
    else console.log('Admin account: already there, not changed.');
    return existing.id;
  }

  const email = requireEnv('ADMIN_EMAIL').trim().toLowerCase();
  const password = requireEnv('ADMIN_PASSWORD');
  if (!email.includes('@')) {
    throw new Error('ADMIN_EMAIL is not an email address.');
  }
  checkPassword('ADMIN_PASSWORD', password);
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

/**
 * Puts the starting data in the database: the admin account, the first
 * exchange rate and the settings.
 *
 * It only adds what is missing. Running it again never changes a rate or a
 * setting that is already there, and changes the admin's password only to
 * NEW_ADMIN_PASSWORD, for when the old one is forgotten.
 *
 * The live site runs it at every start, after the migrations.
 */
export async function addStartingData(): Promise<void> {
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
