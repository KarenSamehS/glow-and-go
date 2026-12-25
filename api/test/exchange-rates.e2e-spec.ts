import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const PHONE = '01012345678';
const SETTINGS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};
const DRESS = {
  description: 'Pink summer dress',
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  originalPriceAed: '100',
  discountedPriceAed: '50',
  quantity: 1,
};

describe('Exchange rates (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let token: string;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('exchange_rates'));
    adminId = await createAdmin(prisma);
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE orders CASCADE`;
    await prisma.exchangeRate.deleteMany();
    await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  /** Enters the items of a new cart and returns the price suggested to Karen. */
  async function suggestedPrice(items: object[]): Promise<string | null> {
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        contactName: 'Test Customer',
        contactPhone: PHONE,
        city: 'alexandria',
        cartUrl: 'https://onelink.shein.com/65/cart',
      })
      .expect(201);
    const { id } = await prisma.order.findFirstOrThrow({
      orderBy: { id: 'desc' },
    });
    await request(app.getHttpServer())
      .put(`/api/v1/admin/orders/${id}/cart-items`)
      .set('Authorization', token)
      .send({ items })
      .expect(200);
    const { body } = (await request(app.getHttpServer())
      .get('/api/v1/admin/orders')
      .set('Authorization', token)
      .expect(200)) as {
      body: { orders: { estimatedItemsEgp: string | null }[] };
    };
    return body.orders[0].estimatedItemsEgp;
  }
  const setRate = (body: object) =>
    request(app.getHttpServer())
      .post('/api/v1/admin/exchange-rates')
      .set('Authorization', token)
      .send(body);

  describe('exchange rates', () => {
    it('uses a new rate for new orders', async () => {
      const { body } = (await setRate({
        aedToEgp: '17.25',
      }).expect(201)) as { body: unknown };
      expect(body).toMatchObject({ aedToEgp: '17.25' });
      const saved = await prisma.exchangeRate.findFirstOrThrow({
        orderBy: { id: 'desc' },
      });
      expect(saved.setById).toBe(adminId);

      expect(await suggestedPrice([DRESS])).toBe('1380.00');
    });

    it('keeps the largest order inside the database limits', async () => {
      await setRate({ aedToEgp: '100' }).expect(201);
      const item = {
        ...DRESS,
        originalPriceAed: '9999.99',
        discountedPriceAed: '9999.99',
        quantity: 99,
      };
      // 999,999 x 99 x 50. NUMERIC(12,2) stops at 9,999,999,999.99.
      expect(await suggestedPrice(Array<object>(50).fill(item))).toBe(
        '4949995050.00',
      );
    });

    it('leaves an order that is already priced as it was', async () => {
      const { id: exchangeRateId } =
        await prisma.exchangeRate.findFirstOrThrow();
      const before = await prisma.order.create({
        data: {
          orderNumber: 'GG-TEST01',
          contactName: 'Test Customer',
          contactPhone: '+201000000000',
          city: 'alexandria',
          exchangeRateId,
          discountLimitPercent: '20',
          estimatedItemsEgp: '1320',
          itemsTotalEgp: '1320',
        },
        include: { exchangeRate: true },
      });

      await setRate({ aedToEgp: '17.25' }).expect(201);

      const after = await prisma.order.findUniqueOrThrow({
        where: { id: before.id },
        include: { exchangeRate: true },
      });
      expect(after).toEqual(before);
      expect(after.exchangeRate.aedToEgp.toString()).toBe('16.5');
    });

    it('lists every rate, newest first', async () => {
      await setRate({ aedToEgp: '17.25' }).expect(201);
      const { body } = (await request(app.getHttpServer())
        .get('/api/v1/admin/exchange-rates')
        .set('Authorization', token)
        .expect(200)) as { body: unknown };
      expect(body).toEqual([
        {
          id: expect.any(Number) as number,
          aedToEgp: '17.25',
          effectiveFrom: expect.any(String) as string,
        },
        expect.objectContaining({ aedToEgp: '16.5' }),
      ]);
    });

    it.each(['0', '-1', '165', '16.55555', 'abc', 16.5, undefined])(
      'refuses a rate of %p',
      async (aedToEgp) => {
        await setRate({ aedToEgp }).expect(400);
        expect(await prisma.exchangeRate.count()).toBe(1);
      },
    );
  });

  it('refuses to show or change exchange rates without a login', async () => {
    const server = app.getHttpServer();
    const path = '/api/v1/admin/exchange-rates';
    await request(server).get(path).expect(401);
    await request(server).post(path).send({ aedToEgp: '1' }).expect(401);
    expect(await prisma.exchangeRate.count()).toBe(1);
  });
});
