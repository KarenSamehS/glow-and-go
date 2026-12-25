import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { callAsOwner, fillDemo } from '../demo/fill-demo';
import { recordDemo } from '../demo/record-demo';
import type { PrismaClient } from '../src/generated/prisma/client';
import { ADMIN, createAdmin, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { SETTINGS } from './test-orders';

const FILE = join(__dirname, '../../web/src/demo/recording.json');

/** Without what is new each time: times, days, order numbers and the login. */
function lasting(recording: unknown): unknown {
  return JSON.parse(
    JSON.stringify(recording)
      .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'a time')
      .replace(/\d{4}-\d{2}-\d{2}/g, 'a day')
      .replace(/GG-[A-Z0-9]{6}/g, 'GG')
      .replaceAll('admin@example.com', ADMIN.email),
  );
}

// The public demo shows recorded answers. If the API changes and the recording
// does not, the demo would show something the app no longer does.
describe('The demo (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const database = await createTestDatabase('demo');
    prisma = database.prisma;
    const setById = await createAdmin(prisma);
    await prisma.exchangeRate.create({ data: { aedToEgp: '16.5', setById } });
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    app = await startTestApp(database.url);
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('still shows what the API answers', async () => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const url = `http://127.0.0.1:${port}`;
    const admin = await callAsOwner(url, ADMIN);
    await fillDemo(prisma, url, admin);

    // If this fails because the API was meant to change, record it again. See
    // "The demo" in docs/guide.md.
    const saved: unknown = JSON.parse(readFileSync(FILE, 'utf8'));
    expect(lasting(await recordDemo(admin))).toEqual(lasting(saved));

    await expect(fillDemo(prisma, url, admin)).rejects.toThrow(
      'already has orders',
    );
  }, 60_000);
});
