import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const SETTINGS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};
const DRESS = {
  originalPriceAed: '100',
  discountedPriceAed: '50',
  isHeavy: false,
  quantity: 1,
};
const QUOTE = { items: [DRESS], city: 'alexandria', deliveryMethod: 'courier' };

describe('Quotes and exchange rates (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let token: string;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('pricing'));
    adminId = await createAdmin(prisma);
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    await prisma.order.deleteMany();
    await prisma.exchangeRate.deleteMany();
    await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const quote = (body: object) =>
    request(app.getHttpServer()).post('/api/v1/quotes').send(body);
  const setRate = (body: object) =>
    request(app.getHttpServer())
      .post('/api/v1/admin/exchange-rates')
      .set('Authorization', token)
      .send(body);

  describe('POST /quotes', () => {
    it('estimates an order to Alexandria, in EGP only', async () => {
      const shirt = {
        originalPriceAed: '60',
        discountedPriceAed: '60.00',
        isHeavy: false,
        quantity: 2,
      };
      // Exactly this and nothing else: no rate and no AED price.
      await quote({ ...QUOTE, items: [DRESS, shirt] }).expect(200, {
        items: [
          { unitPriceEgp: '1320.00', lineTotalEgp: '1320.00' },
          { unitPriceEgp: '990.00', lineTotalEgp: '1980.00' },
        ],
        hasUnpricedItems: false,
        itemsTotalEgp: '3300.00',
        depositEgp: '990.00',
        deliveryOptions: [
          { maxWeightKg: null, feeEgp: '70.00', totalEgp: '3370.00' },
        ],
      });
    });

    const BAG = { ...DRESS, isHeavy: true, quantity: 2 };

    it('gives a heavy item no price, and leaves it out of the total', async () => {
      await quote({ ...QUOTE, items: [BAG, DRESS] }).expect(200, {
        items: [
          { unitPriceEgp: null, lineTotalEgp: null },
          { unitPriceEgp: '1320.00', lineTotalEgp: '1320.00' },
        ],
        hasUnpricedItems: true,
        itemsTotalEgp: '1320.00',
        depositEgp: null,
        deliveryOptions: [
          { maxWeightKg: null, feeEgp: '70.00', totalEgp: '1390.00' },
        ],
      });
    });

    it('gives no total, not zero, when every item is heavy', async () => {
      await quote({ ...QUOTE, items: [BAG] }).expect(200, {
        items: [{ unitPriceEgp: null, lineTotalEgp: null }],
        hasUnpricedItems: true,
        itemsTotalEgp: null,
        depositEgp: null,
        deliveryOptions: [
          { maxWeightKg: null, feeEgp: '70.00', totalEgp: null },
        ],
      });
    });

    it('shows both delivery fees for Cairo', async () => {
      const { body } = (await quote({
        ...QUOTE,
        city: 'cairo',
      }).expect(200)) as { body: unknown };
      expect(body).toMatchObject({
        depositEgp: '396.00',
        deliveryOptions: [
          { maxWeightKg: 2, feeEgp: '140.00', totalEgp: '1460.00' },
          { maxWeightKg: 5, feeEgp: '190.00', totalEgp: '1510.00' },
        ],
      });
    });

    it.each(['alexandria', 'cairo'])(
      'is free to pick up in %s',
      async (city) => {
        const { body } = (await quote({
          ...QUOTE,
          city,
          deliveryMethod: 'pickup',
        }).expect(200)) as { body: unknown };
        expect(body).toMatchObject({
          deliveryOptions: [
            { maxWeightKg: null, feeEgp: '0.00', totalEgp: '1320.00' },
          ],
        });
      },
    );

    it('saves nothing', async () => {
      await quote(QUOTE).expect(200);
      expect(await prisma.order.count()).toBe(0);
      expect(await prisma.orderItem.count()).toBe(0);
    });

    const withItem = (change: object) => ({
      ...QUOTE,
      items: [{ ...DRESS, ...change }],
    });
    it.each([
      ['no body', {}],
      ['no items', { ...QUOTE, items: [] }],
      ['an item that is not an object', { ...QUOTE, items: [null] }],
      ['too many items', { ...QUOTE, items: Array(51).fill(DRESS) }],
      ['another city', { ...QUOTE, city: 'giza' }],
      ['another delivery method', { ...QUOTE, deliveryMethod: 'post' }],
      ['an unknown field', { ...QUOTE, aedToEgp: '1' }],
      ['an unknown field on an item', withItem({ unitPriceEgp: '1' })],
      ['a price sent as a number', withItem({ originalPriceAed: 100 })],
      ['a price of zero', withItem({ discountedPriceAed: '0' })],
      ['a negative price', withItem({ discountedPriceAed: '-5' })],
      ['a price that is not a number', withItem({ originalPriceAed: 'NaN' })],
      ['a price written as 1e2', withItem({ originalPriceAed: '1e2' })],
      ['three decimals', withItem({ originalPriceAed: '100.005' })],
      ['a price above the limit', withItem({ originalPriceAed: '10000' })],
      [
        'a discounted price above the original',
        withItem({ discountedPriceAed: '100.01' }),
      ],
      ['no answer to whether it is heavy', withItem({ isHeavy: undefined })],
      ['a heavy mark sent as text', withItem({ isHeavy: 'false' })],
      ['no pieces', withItem({ quantity: 0 })],
      ['half a piece', withItem({ quantity: 1.5 })],
      ['too many pieces', withItem({ quantity: 100 })],
    ])('refuses %s', async (_name, body) => {
      await quote(body).expect(400);
    });

    it('keeps the largest order it accepts inside the database limits', async () => {
      await setRate({ aedToEgp: '100' }).expect(201);
      const item = {
        originalPriceAed: '9999.99',
        discountedPriceAed: '9999.99',
        isHeavy: false,
        quantity: 99,
      };
      const { body } = (await quote({
        ...QUOTE,
        items: Array(50).fill(item),
      }).expect(200)) as { body: unknown };
      // 999,999 x 99 x 50. NUMERIC(12,2) stops at 9,999,999,999.99.
      expect(body).toMatchObject({ itemsTotalEgp: '4949995050.00' });
    });

    it('fails, without saying why, when a setting is missing', async () => {
      const where = { key: 'deposit_percent' };
      await prisma.setting.delete({ where });
      try {
        await quote(QUOTE).expect(500, {
          statusCode: 500,
          message: 'Internal server error',
        });
      } finally {
        await prisma.setting.create({ data: { ...where, value: '30' } });
      }
    });
  });

  describe('exchange rates', () => {
    it('uses a new rate for new quotes', async () => {
      const { body } = (await setRate({
        aedToEgp: '17.25',
      }).expect(201)) as { body: unknown };
      expect(body).toMatchObject({ aedToEgp: '17.25' });
      const saved = await prisma.exchangeRate.findFirstOrThrow({
        orderBy: { id: 'desc' },
      });
      expect(saved.setById).toBe(adminId);

      const { body: estimate } = (await quote(QUOTE).expect(200)) as {
        body: unknown;
      };
      expect(estimate).toMatchObject({ itemsTotalEgp: '1380.00' });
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
          deliveryMethod: 'pickup',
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
