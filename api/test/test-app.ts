import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import request from 'supertest';
import { EmailSender } from '../src/alerts/email-sender';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { GuideFile } from '../src/help/guide-file';
import { HelpAi } from '../src/help/help-ai';
import type { PrismaClient } from '../src/generated/prisma/client';

export const JWT_SECRET = 'a-secret-that-only-the-tests-use';
export const ADMIN = {
  email: 'owner@example.com',
  password: 'a-long-test-password',
};

/**
 * Starts the API against one database. It never sends real emails, and never
 * calls a real AI service: the help assistant is off unless a stand-in is given.
 */
export async function startTestApp(
  databaseUrl: string,
  {
    screenshotFolder = join(tmpdir(), 'glow-and-go-test-screenshots'),
    emailSender = null,
    helpAi = null,
    guide = new GuideFile(),
  }: {
    screenshotFolder?: string;
    emailSender?: EmailSender | null;
    helpAi?: HelpAi | null;
    guide?: GuideFile;
  } = {},
): Promise<NestExpressApplication<Server>> {
  process.env.DATABASE_URL = databaseUrl;
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.SCREENSHOT_FOLDER = screenshotFolder;
  const module = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(EmailSender)
    .useValue(emailSender)
    .overrideProvider(HelpAi)
    .useValue(helpAi)
    .overrideProvider(GuideFile)
    .useValue(guide)
    .compile();
  const app = module.createNestApplication<NestExpressApplication<Server>>();
  configureApp(app);
  await app.init();
  return app;
}

/** Adds the admin that `logIn` logs in as, and returns its id. */
export async function createAdmin(prisma: PrismaClient): Promise<number> {
  const { id } = await prisma.adminUser.create({
    data: { email: ADMIN.email, passwordHash: await hash(ADMIN.password) },
  });
  return id;
}

/** Logs in as a person would. Returns the Authorization header to send. */
export async function logIn(
  app: NestExpressApplication<Server>,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/api/v1/admin/auth/login')
    .send(ADMIN)
    .expect(200);
  return `Bearer ${(response.body as { accessToken: string }).accessToken}`;
}

/** What an endpoint answered, for comparing with toMatchObject or toEqual. */
export async function bodyOf(
  answer: PromiseLike<{ body: unknown }>,
): Promise<unknown> {
  return (await answer).body;
}
