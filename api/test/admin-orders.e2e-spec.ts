import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const DAY = 24 * 60 * 60 * 1000;
const PHONE = '+201012345678';
const OTHER_PHONE = '+201112345678';

/** The dress and the bag from the approved design, once confirmed. */
const PRICED = {
  itemsTotalEgp: '2410',
  deliveryMethod: 'courier' as const,
  address: '1 Test Street',
  deliveryFeeEgp: '70',
  totalEgp: '2480',
  depositEgp: '723',
  quotedAt: new Date(),
  quoteExpiresAt: new Date(Date.now() + DAY),
};

interface List {
  orders: { orderNumber: string }[];
  page: number;
  pageSize: number;
  total: number;
}

describe('Admin orders (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let rateId: number;
  let batchId: number;
  let token: string;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('admin_orders'));
    adminId = await createAdmin(prisma);
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
    const batch = await prisma.batch.create({
      data: { name: 'January', orderDate: new Date('2027-01-10') },
    });
    batchId = batch.id;
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    await prisma.refund.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.orderStatusHistory.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const get = (path: string) =>
    request(app.getHttpServer())
      .get(`/api/v1/admin/orders${path}`)
      .set('Authorization', token);

  async function list(query = ''): Promise<List> {
    return (await get(query).expect(200)).body as List;
  }
  async function numbers(query: string): Promise<string[]> {
    return (await list(query)).orders.map((order) => order.orderNumber);
  }

  function createOrder(
    orderNumber: string,
    data: Partial<Prisma.OrderUncheckedCreateInput> = {},
  ) {
    return prisma.order.create({
      data: {
        orderNumber,
        contactName: 'Test Customer',
        contactPhone: PHONE,
        city: 'alexandria',
        exchangeRateId: rateId,
        discountLimitPercent: '20',
        estimatedItemsEgp: '3300',
        ...data,
      },
    });
  }
  const pay = (
    orderId: number,
    data: Partial<Prisma.PaymentUncheckedCreateInput> = {},
  ) =>
    prisma.payment.create({
      data: {
        orderId,
        type: 'deposit',
        expectedEgp: '723',
        status: 'confirmed',
        confirmedEgp: '723',
        instapayReference: `${orderId}-${Math.random()}`,
        screenshotId: 'test-screenshot',
        ...data,
      },
    });

  describe('GET /admin/orders', () => {
    it('is empty before there are orders', async () => {
      expect(await list()).toEqual({
        orders: [],
        page: 1,
        pageSize: 20,
        total: 0,
      });
    });

    it('sums up a new request', async () => {
      const { id } = await createOrder('GG-NEW222');
      expect((await list()).orders).toEqual([
        {
          id,
          orderNumber: 'GG-NEW222',
          status: 'requested',
          quoteExpired: false,
          paymentInReview: false,
          contactName: 'Test Customer',
          contactPhone: PHONE,
          city: 'alexandria',
          deliveryMethod: null,
          batch: null,
          cartUrl: null,
          estimatedItemsEgp: '3300.00',
          price: null,
          paidEgp: '0.00',
          refundedEgp: '0.00',
          balanceEgp: null,
          createdAt: expect.any(String) as string,
        },
      ]);
    });

    it('sums up the price, the payments and the batch', async () => {
      const { id } = await createOrder('GG-PAID22', {
        ...PRICED,
        status: 'out_for_delivery',
        batchId,
      });
      await pay(id);
      await pay(id, { status: 'rejected', confirmedEgp: null });
      await pay(id, { type: 'balance', status: 'pending', confirmedEgp: null });
      expect((await list()).orders).toMatchObject([
        {
          batch: { id: batchId, name: 'January' },
          price: { totalEgp: '2480.00', depositEgp: '723.00' },
          paidEgp: '723.00',
          balanceEgp: '1757.00',
          paymentInReview: true,
        },
      ]);
    });

    it('marks a quote that ran out', async () => {
      const quoted = { ...PRICED, status: 'quoted' as const };
      await createOrder('GG-LATE22', {
        ...quoted,
        quoteExpiresAt: new Date(Date.now() - DAY),
      });
      await createOrder('GG-GOOD22', quoted);
      expect((await list()).orders).toMatchObject([
        { orderNumber: 'GG-GOOD22', quoteExpired: false },
        { orderNumber: 'GG-LATE22', quoteExpired: true },
      ]);
    });

    it('filters by status, batch and phone, alone or together', async () => {
      await createOrder('GG-A');
      await createOrder('GG-B', { status: 'arrived', batchId });
      await createOrder('GG-C', { status: 'arrived', batchId });
      await createOrder('GG-D', {
        status: 'arrived',
        contactPhone: OTHER_PHONE,
      });

      expect(await numbers('')).toEqual(['GG-D', 'GG-C', 'GG-B', 'GG-A']);
      expect(await numbers('?status=requested')).toEqual(['GG-A']);
      expect(await numbers('?status=cancelled')).toEqual([]);
      expect(await numbers(`?batch=${batchId}`)).toEqual(['GG-C', 'GG-B']);
      expect(await numbers(`?batch=${batchId + 1}`)).toEqual([]);
      expect(await numbers('?phone=01112345678')).toEqual(['GG-D']);
      expect(await numbers('?phone=%2B20%20111%20234%205678')).toEqual([
        'GG-D',
      ]);
      expect(await numbers('?status=arrived&phone=01012345678')).toEqual([
        'GG-C',
        'GG-B',
      ]);
      expect((await list('?status=arrived')).total).toBe(3);
    });

    it('filters by whether the deposit is paid', async () => {
      await createOrder('GG-REQUESTED');
      const part = await createOrder('GG-PART', {
        ...PRICED,
        status: 'quoted',
      });
      await pay(part.id, { confirmedEgp: '700' });
      for (const status of [
        'deposit_paid',
        'ordered',
        'arrived',
        'out_for_delivery',
        'ready_for_pickup',
        'delivered',
      ] as const) {
        await createOrder(`GG-${status}`, { ...PRICED, status });
      }
      await createOrder('GG-CANCELLED-UNPAID', { status: 'cancelled' });
      const paid = await createOrder('GG-CANCELLED-PAID', {
        ...PRICED,
        status: 'cancelled',
      });
      await pay(paid.id);

      expect(await numbers('?depositPaid=true')).toEqual([
        'GG-CANCELLED-PAID',
        'GG-delivered',
        'GG-ready_for_pickup',
        'GG-out_for_delivery',
        'GG-arrived',
        'GG-ordered',
        'GG-deposit_paid',
      ]);
      expect(await numbers('?depositPaid=false')).toEqual([
        'GG-CANCELLED-UNPAID',
        'GG-PART',
        'GG-REQUESTED',
      ]);
      expect(await numbers('?depositPaid=true&status=cancelled')).toEqual([
        'GG-CANCELLED-PAID',
      ]);
      expect(await numbers('?depositPaid=false&status=cancelled')).toEqual([
        'GG-CANCELLED-UNPAID',
      ]);
    });

    describe('what needs doing', () => {
      const ranOut = { quoteExpiresAt: new Date(Date.now() - DAY) };

      beforeEach(async () => {
        const quoted = { ...PRICED, status: 'quoted' as const };
        await createOrder('GG-NEW');
        await createOrder('GG-WAITING', quoted);
        await createOrder('GG-RAN-OUT', { ...quoted, ...ranOut });
        // Paid in time and still being checked, so its price holds.
        const sent = await createOrder('GG-SENT', { ...quoted, ...ranOut });
        await pay(sent.id, { status: 'pending', confirmedEgp: null });
        const refused = await createOrder('GG-REFUSED', {
          ...quoted,
          ...ranOut,
        });
        await pay(refused.id, { status: 'rejected', confirmedEgp: null });
        const paid = { ...PRICED, status: 'deposit_paid' as const };
        await createOrder('GG-NO-BATCH', paid);
        await createOrder('GG-IN-BATCH', { ...paid, batchId });
        for (const status of [
          'ordered',
          'arrived',
          'out_for_delivery',
          'ready_for_pickup',
          'delivered',
          'cancelled',
        ] as const) {
          await createOrder(`GG-${status}`, { ...PRICED, status, batchId });
        }
      });

      it('filters by it', async () => {
        expect(await numbers('?need=price')).toEqual([
          'GG-REFUSED',
          'GG-RAN-OUT',
          'GG-NEW',
        ]);
        expect(await numbers('?need=payment_check')).toEqual(['GG-SENT']);
        expect(await numbers('?need=batch')).toEqual(['GG-NO-BATCH']);
        expect(await numbers('?need=shein_order')).toEqual([
          'GG-IN-BATCH',
          'GG-NO-BATCH',
        ]);
        expect(await numbers('?need=delivery')).toEqual([
          'GG-ready_for_pickup',
          'GG-out_for_delivery',
          'GG-arrived',
        ]);
        expect(await numbers('?need=price&status=quoted')).toEqual([
          'GG-REFUSED',
          'GG-RAN-OUT',
        ]);
      });

      it('counts it', async () => {
        expect((await get('/needs').expect(200)).body).toEqual({
          price: 3,
          payment_check: 1,
          batch: 1,
          shein_order: 2,
          delivery: 3,
        });
      });
    });

    it('searches the name, the order number and the phone', async () => {
      await createOrder('GG-7K4M2Q', { contactName: 'Mariam Adel' });
      await createOrder('GG-222222', {
        contactName: 'Nour 50%',
        contactPhone: OTHER_PHONE,
      });

      expect(await numbers('?search=mariam')).toEqual(['GG-7K4M2Q']);
      expect(await numbers('?search=%20ADEL%20')).toEqual(['GG-7K4M2Q']);
      expect(await numbers('?search=7k4m')).toEqual(['GG-7K4M2Q']);
      expect(await numbers('?search=0111%20234')).toEqual(['GG-222222']);
      expect(await numbers('?search=01112345678')).toEqual(['GG-222222']);
      expect(await numbers('?search=%2B201112345678')).toEqual(['GG-222222']);
      // Signs that mean something to the database are only text here.
      expect(await numbers('?search=%25')).toEqual(['GG-222222']);
      expect(await numbers('?search=_')).toEqual([]);
      expect(await numbers('?search=mariam&status=quoted')).toEqual([]);
    });

    it('shows 20 to a page, newest first', async () => {
      for (let i = 1; i <= 21; i++) await createOrder(`GG-${i}`);
      const first = await list();
      expect(first).toMatchObject({ page: 1, total: 21 });
      expect(first.orders).toHaveLength(20);
      expect(first.orders[0].orderNumber).toBe('GG-21');
      expect(await list('?page=2')).toMatchObject({
        orders: [{ orderNumber: 'GG-1' }],
        page: 2,
        total: 21,
      });
      expect(await list('?page=3')).toMatchObject({ orders: [], total: 21 });
    });

    it.each([
      'status=paid',
      'status=requested&status=quoted',
      'batch=January',
      'batch=0',
      'batch=1.5',
      'batch=2147483648',
      'batch=',
      'phone=12345',
      'depositPaid=yes',
      'depositPaid=',
      'need=money',
      'search=',
      'page=0',
      'page=100001',
      'name=Test',
    ])('refuses ?%s', async (query) => {
      await get(`?${query}`).expect(400);
    });
  });

  describe('GET /admin/orders/:id', () => {
    it('shows everything Karen needs to price the order', async () => {
      const { id } = await createOrder('GG-FULL22', {
        ...PRICED,
        status: 'quoted',
        items: {
          create: [
            {
              source: 'shein_link',
              sheinUrl: 'https://ar.shein.com/dress-p-1.html',
              size: 'M',
              color: 'Pink',
              quantity: 1,
              originalPriceAed: '100',
              discountedPriceAed: '50',
              chargedPriceAed: '80',
              unitPriceEgp: '1320',
              lineTotalEgp: '1320',
            },
            {
              source: 'shein_link',
              sheinUrl: 'https://ar.shein.com/bag-p-2.html',
              quantity: 1,
              isHeavy: true,
              originalPriceAed: '60',
              discountedPriceAed: '60',
            },
          ],
        },
        statusHistory: {
          create: [
            { toStatus: 'requested' },
            {
              fromStatus: 'requested',
              toStatus: 'quoted',
              changedById: adminId,
              note: 'Heavy bag',
            },
          ],
        },
      });
      const { body } = (await get(`/${id}`).expect(200)) as { body: unknown };
      expect(body).toMatchObject({
        id,
        orderNumber: 'GG-FULL22',
        address: '1 Test Street',
        aedToEgp: '16.5',
        discountLimitPercent: '20',
        deliveredAt: null,
        balanceEgp: '2480.00',
        items: [
          {
            sheinUrl: 'https://ar.shein.com/dress-p-1.html',
            size: 'M',
            color: 'Pink',
            quantity: 1,
            isHeavy: false,
            suggestedUnitPriceEgp: '1320.00',
            originalPriceAed: '100.00',
            discountedPriceAed: '50.00',
            chargedPriceAed: '80.00',
            unitPriceEgp: '1320.00',
            lineTotalEgp: '1320.00',
            heavySurchargeEgp: '0.00',
            removedQuantity: 0,
            removedReason: null,
          },
          {
            size: null,
            isHeavy: true,
            suggestedUnitPriceEgp: '990.00',
            chargedPriceAed: null,
            unitPriceEgp: null,
          },
        ],
        history: [
          { fromStatus: null, toStatus: 'requested', changedBy: null },
          {
            fromStatus: 'requested',
            toStatus: 'quoted',
            changedBy: 'owner@example.com',
            note: 'Heavy bag',
          },
        ],
      });
    });

    it('says when there is no such order', async () => {
      await get('/999999').expect(404);
    });

    it.each(['abc', '0', '-1', '2147483648'])('refuses %s', async (id) => {
      await get(`/${id}`).expect(400);
    });
  });
});
