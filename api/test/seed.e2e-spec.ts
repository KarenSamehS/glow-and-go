import { spawnSync } from 'node:child_process';
import { verify } from 'argon2';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createTestDatabase } from './test-database';

const PASSWORD = 'a-long-test-password';

/** Runs the same command a person would. */
function runSeed(
  url: string,
  env: {
    ADMIN_EMAIL?: string;
    ADMIN_PASSWORD?: string;
    NEW_ADMIN_PASSWORD?: string;
  },
) {
  const result = spawnSync('npx', ['prisma', 'db', 'seed'], {
    // Empty values also stop a local .env file from filling these in.
    env: {
      ...process.env,
      ADMIN_EMAIL: '',
      ADMIN_PASSWORD: '',
      NEW_ADMIN_PASSWORD: '',
      ...env,
      DATABASE_URL: url,
    },
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

// The tests run in order: each one starts from what the last one left.
describe('Seed (e2e)', () => {
  let url: string;
  let prisma: PrismaClient;

  beforeAll(async () => {
    ({ url, prisma } = await createTestDatabase('seed'));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('refuses to make an admin account without an email', async () => {
    const { status, output } = runSeed(url, { ADMIN_PASSWORD: PASSWORD });
    expect(status).not.toBe(0);
    expect(output).toContain('ADMIN_EMAIL is not set');
    expect(await prisma.adminUser.count()).toBe(0);
  });

  it('refuses a short password', async () => {
    const { status, output } = runSeed(url, {
      ADMIN_EMAIL: 'owner@example.com',
      ADMIN_PASSWORD: 'elevenchars',
    });
    expect(status).not.toBe(0);
    expect(output).toContain('at least 12 characters');
    expect(output).not.toContain('elevenchars');
    expect(await prisma.adminUser.count()).toBe(0);
  });

  it('adds the admin, the rate and the settings', async () => {
    const { status, output } = runSeed(url, {
      ADMIN_EMAIL: ' Owner@Example.com ',
      ADMIN_PASSWORD: PASSWORD,
    });
    expect(output).not.toContain(PASSWORD);
    expect(status).toBe(0);

    const admin = await prisma.adminUser.findFirstOrThrow();
    expect(admin.email).toBe('owner@example.com');
    expect(admin.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(admin.passwordHash, PASSWORD)).toBe(true);

    const rates = await prisma.exchangeRate.findMany();
    expect(rates).toHaveLength(1);
    expect(rates[0].aedToEgp.toString()).toBe('16.5');
    expect(rates[0].setById).toBe(admin.id);

    const settings = await prisma.setting.findMany();
    expect(Object.fromEntries(settings.map((s) => [s.key, s.value]))).toEqual({
      deposit_percent: '30',
      discount_limit_percent: '20',
      quote_hours: '24',
      delivery_fee_alexandria_egp: '70',
      delivery_fee_cairo_up_to_2kg_egp: '140',
      delivery_fee_cairo_up_to_5kg_egp: '190',
    });
  });

  it('changes nothing that is already there when run again', async () => {
    const admin = await prisma.adminUser.findFirstOrThrow();
    await prisma.exchangeRate.create({
      data: { aedToEgp: '17.25', setById: admin.id },
    });
    await prisma.setting.update({
      where: { key: 'deposit_percent' },
      data: { value: '40' },
    });
    await prisma.setting.delete({ where: { key: 'quote_hours' } });

    const { status } = runSeed(url, {
      ADMIN_EMAIL: 'someone-else@example.com',
      ADMIN_PASSWORD: 'another-long-password',
    });
    expect(status).toBe(0);

    expect(await prisma.adminUser.findMany()).toEqual([admin]);
    expect(await prisma.exchangeRate.count()).toBe(2);
    const deposit = await prisma.setting.findUniqueOrThrow({
      where: { key: 'deposit_percent' },
    });
    expect(deposit.value).toBe('40');
    // A missing setting is filled in again.
    expect(await prisma.setting.count()).toBe(6);
  });

  describe('with NEW_ADMIN_PASSWORD', () => {
    const NEW_PASSWORD = 'the-password-after-that';
    const activeLogins = () =>
      prisma.adminSession.count({ where: { revokedAt: null } });

    beforeAll(async () => {
      const { id } = await prisma.adminUser.findFirstOrThrow();
      await prisma.adminSession.create({ data: newLogin(id, 'old') });
    });

    it.each([
      ['a short password', 'elevenchars', 'at least 12 characters'],
      ['a space or line break copied with it', `${NEW_PASSWORD}\n`, 'space'],
    ])('refuses %s', async (_name, password, reason) => {
      const before = await prisma.adminUser.findFirstOrThrow();
      const { status, output } = runSeed(url, { NEW_ADMIN_PASSWORD: password });
      expect(status).not.toBe(0);
      expect(output).toContain(reason);
      expect(output).not.toContain(password.trim());
      expect(await prisma.adminUser.findFirstOrThrow()).toEqual(before);
      expect(await activeLogins()).toBe(1);
    });

    it('changes the password and ends every login', async () => {
      const before = await prisma.adminUser.findFirstOrThrow();
      const { status, output } = runSeed(url, {
        NEW_ADMIN_PASSWORD: NEW_PASSWORD,
      });
      expect(output).not.toContain(NEW_PASSWORD);
      expect(status).toBe(0);

      const { passwordHash, ...rest } =
        await prisma.adminUser.findFirstOrThrow();
      expect(await verify(passwordHash, NEW_PASSWORD)).toBe(true);
      expect(before).toMatchObject(rest);
      expect(await activeLogins()).toBe(0);
    });

    it('changes nothing if it is left there for the next start', async () => {
      const admin = await prisma.adminUser.findFirstOrThrow();
      await prisma.adminSession.create({ data: newLogin(admin.id, 'new') });
      expect(runSeed(url, { NEW_ADMIN_PASSWORD: NEW_PASSWORD }).status).toBe(0);
      expect(await prisma.adminUser.findFirstOrThrow()).toEqual(admin);
      expect(await activeLogins()).toBe(1);
    });
  });
});

function newLogin(adminId: number, refreshTokenHash: string) {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  return { adminId, refreshTokenHash, expiresAt };
}
