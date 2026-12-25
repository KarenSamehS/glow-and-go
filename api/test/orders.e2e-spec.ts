import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import * as orderNumbers from '../src/orders/order-number';
import { startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const SETTINGS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};
const PHONE = '+201012345678';
const DRESS = {
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  size: 'M',
  color: 'Pink',
  originalPriceAed: '100',
  discountedPriceAed: '50',
  quantity: 1,
};
const BAG = {
  sheinUrl: 'https://onelink.shein.com/51/bag',
  originalPriceAed: '60',
  discountedPriceAed: '60',
  quantity: 2,
};
const ORDER = {
  contactName: 'Test Customer',
  contactPhone: '010 1234 5678',
  city: 'alexandria',
  items: [DRESS, BAG],
};
const NOT_FOUND = {
  statusCode: 404,
  error: 'Not Found',
  message: 'No order was found with this order number and phone number.',
};

describe('Placing and tracking orders (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let rateId: number;
  let visitors = 0;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('orders'));
    const admin = await prisma.adminUser.create({
      data: { email: 'owner@example.com', passwordHash: 'unused' },
    });
    adminId = admin.id;
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    // One proxy, so each test can say which visitor a request comes from.
    process.env.TRUSTED_PROXIES = '1';
    app = await startTestApp(url);
  });

  beforeEach(async () => {
    await prisma.setting.deleteMany({ where: { key: 'instapay_address' } });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    delete process.env.TRUSTED_PROXIES;
    await app.close();
    await prisma.$disconnect();
  });

  /** Every request is a new visitor, unless the test names one. */
  function post(path: string, body: object, visitor = newVisitor()) {
    return request(app.getHttpServer())
      .post(`/api/v1${path}`)
      .set('X-Forwarded-For', visitor)
      .send(body);
  }
  function newVisitor() {
    visitors++;
    return `10.0.${Math.floor(visitors / 250)}.${(visitors % 250) + 1}`;
  }
  /** Every order has a new key, unless the test repeats one. */
  const place = (body: object, key: string = randomUUID()) =>
    post('/orders', body).set('Idempotency-Key', key);
  const track = (body: object) => post('/orders/track', body);

  async function placeOrder(body: object = ORDER): Promise<string> {
    const response = await place(body).expect(201);
    return (response.body as { orderNumber: string }).orderNumber;
  }
  async function trackOrder(orderNumber: string): Promise<unknown> {
    const response = await track({ orderNumber, phone: PHONE }).expect(200);
    return response.body;
  }

  describe('POST /orders', () => {
    /** Prices come back from the database as decimals, not text. */
    const aed = (original: string, discounted: string) => ({
      originalPriceAed: decimal(original),
      discountedPriceAed: decimal(discounted),
    });
    const decimal = (value: string) =>
      ({
        asymmetricMatch: (actual: unknown) => String(actual) === value,
      }) as unknown;

    it('saves the request, its items and its first status', async () => {
      const { body } = (await place(ORDER).expect(201)) as {
        body: { orderNumber: string };
      };
      expect(body).toEqual({
        orderNumber: expect.stringMatching(/^GG-[2-9A-Z]{6}$/) as string,
      });

      const saved = await prisma.order.findUniqueOrThrow({
        where: { orderNumber: body.orderNumber },
        include: { items: { orderBy: { id: 'asc' } }, statusHistory: true },
      });
      expect(saved).toMatchObject({
        status: 'requested',
        contactName: 'Test Customer',
        contactPhone: PHONE,
        city: 'alexandria',
        address: null,
        deliveryMethod: null,
        deliveryFeeEgp: null,
        exchangeRateId: rateId,
        totalEgp: null,
        depositEgp: null,
        quoteExpiresAt: null,
      });
      expect(saved.discountLimitPercent.toString()).toBe('20');
      // For Karen: 1,320 for the dress and 990 for each of the two bags.
      expect(saved.estimatedItemsEgp?.toString()).toBe('3300');
      expect(saved.items).toMatchObject([
        { ...DRESS, isHeavy: false, source: 'shein_link', ...aed('100', '50') },
        { ...BAG, size: null, color: null, ...aed('60', '60') },
      ]);
      expect(saved.items.map((item) => item.unitPriceEgp)).toEqual([
        null,
        null,
      ]);
      expect(saved.statusHistory).toMatchObject([
        { fromStatus: null, toStatus: 'requested', changedById: null },
      ]);
    });

    it('fails, without saying why, when a setting is missing', async () => {
      const where = { key: 'discount_limit_percent' };
      await prisma.setting.delete({ where });
      try {
        await place(ORDER).expect(500, {
          statusCode: 500,
          message: 'Internal server error',
        });
      } finally {
        await prisma.setting.create({ data: { ...where, value: '20' } });
      }
    });

    it('takes extra spaces off what the customer typed', async () => {
      const orderNumber = await placeOrder({
        ...ORDER,
        contactName: '  منى أحمد \n',
        items: [{ ...DRESS, size: ' M ' }],
      });
      const saved = await prisma.order.findUniqueOrThrow({
        where: { orderNumber },
        include: { items: true },
      });
      expect(saved.contactName).toBe('منى أحمد');
      expect(saved.items[0].size).toBe('M');
    });

    it('picks another number when one is taken', async () => {
      const taken = await placeOrder();
      jest
        .spyOn(orderNumbers, 'newOrderNumber')
        .mockReturnValueOnce(taken)
        .mockReturnValueOnce('GG-NEXT22');
      expect(await placeOrder()).toBe('GG-NEXT22');
    });

    it('gives up, saving nothing, if every number is taken', async () => {
      const taken = await placeOrder();
      const before = await prisma.order.count();
      const spy = jest
        .spyOn(orderNumbers, 'newOrderNumber')
        .mockReturnValue(taken);
      await place(ORDER).expect(500);
      expect(spy).toHaveBeenCalledTimes(5);
      expect(await prisma.order.count()).toBe(before);
    });

    describe('sent twice', () => {
      const count = () => prisma.order.count();

      it('returns the first order and saves nothing more', async () => {
        const key = randomUUID();
        const first = await place(ORDER, key).expect(201);
        const before = await count();
        await place(ORDER, key).expect(201, first.body as object);
        await place(ORDER, key.toUpperCase()).expect(201, first.body as object);
        expect(await count()).toBe(before);
      });

      it('makes one order when ten arrive at the same moment', async () => {
        const key = randomUUID();
        const before = await count();
        const responses = await Promise.all(
          Array.from({ length: 10 }, () => place(ORDER, key)),
        );
        expect(responses.map((response) => response.status)).toEqual(
          Array(10).fill(201),
        );
        const numbers = responses.map(
          (response) => (response.body as { orderNumber: string }).orderNumber,
        );
        expect(new Set(numbers).size).toBe(1);
        expect(await count()).toBe(before + 1);
      });

      it('makes two orders with two keys, even if they are the same', async () => {
        expect(await placeOrder()).not.toBe(await placeOrder());
      });

      it('refuses a key that was used for a different order', async () => {
        const key = randomUUID();
        await place(ORDER, key).expect(201);
        const before = await count();
        await place({ ...ORDER, items: [DRESS] }, key).expect(422);
        expect(await count()).toBe(before);
      });

      it('can use the key again after a request that was refused', async () => {
        const key = randomUUID();
        await place({ ...ORDER, items: [] }, key).expect(400);
        await place(ORDER, key).expect(201);
      });

      it('refuses a missing key, or one that is not a UUID', async () => {
        const before = await count();
        await post('/orders', ORDER).expect(400);
        await place(ORDER, 'order-1').expect(400);
        expect(await count()).toBe(before);
      });
    });

    const without = (field: keyof typeof ORDER) => ({
      ...ORDER,
      [field]: undefined,
    });
    const withItem = (change: object) => ({
      ...ORDER,
      items: [{ ...DRESS, ...change }],
    });
    it.each([
      ['no body', {}],
      ['no name', without('contactName')],
      ['a blank name', { ...ORDER, contactName: '   ' }],
      ['a long name', { ...ORDER, contactName: 'a'.repeat(101) }],
      ['a name that is not text', { ...ORDER, contactName: ['a'] }],
      ['a name PostgreSQL cannot store', { ...ORDER, contactName: 'a\0b' }],
      ['no phone', without('contactPhone')],
      ['a wrong phone', { ...ORDER, contactPhone: '0101234567' }],
      ['a phone sent as a number', { ...ORDER, contactPhone: 1012345678 }],
      ['an address', { ...ORDER, address: '1 Test Street' }],
      ['another city', { ...ORDER, city: 'giza' }],
      ['a delivery method', { ...ORDER, deliveryMethod: 'pickup' }],
      ['no items', { ...ORDER, items: [] }],
      ['too many items', { ...ORDER, items: Array(51).fill(DRESS) }],
      ['an item that is not an object', { ...ORDER, items: [null] }],
      ['no link', withItem({ sheinUrl: undefined })],
      ['a link to another site', withItem({ sheinUrl: 'https://example.com' })],
      ['a long size', withItem({ size: 'a'.repeat(51) })],
      ['an answer to whether it is heavy', withItem({ isHeavy: false })],
      ['no pieces', withItem({ quantity: 0 })],
      ['half a piece', withItem({ quantity: 1.5 })],
      ['too many pieces', withItem({ quantity: 100 })],
      ['a price of zero', withItem({ discountedPriceAed: '0' })],
      ['a negative price', withItem({ discountedPriceAed: '-5' })],
      ['a price that is not a number', withItem({ originalPriceAed: 'NaN' })],
      ['a price written as 1e2', withItem({ originalPriceAed: '1e2' })],
      ['three decimals', withItem({ originalPriceAed: '100.005' })],
      ['a price above the limit', withItem({ originalPriceAed: '10000' })],
      ['a price sent as a number', withItem({ originalPriceAed: 100 })],
      ['a discounted price too high', withItem({ discountedPriceAed: '101' })],
      ['a price in EGP', withItem({ unitPriceEgp: '1' })],
      ['a status', { ...ORDER, status: 'deposit_paid' }],
    ])('refuses %s', async (_name, body) => {
      const before = await prisma.order.count();
      await place(body).expect(400);
      expect(await prisma.order.count()).toBe(before);
    });
  });

  describe('POST /orders/track', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const inOneDay = () => new Date(Date.now() + DAY);
    const oneDayAgo = () => new Date(Date.now() - DAY);

    /** The dress and the bag from the approved design, once confirmed. */
    async function quotedOrder(
      data: Partial<Prisma.OrderUncheckedUpdateInput> = {},
    ) {
      const orderNumber = await placeOrder();
      const { id } = await prisma.order.update({
        where: { orderNumber },
        data: {
          status: 'quoted',
          itemsTotalEgp: '2410',
          totalEgp: '2410',
          depositEgp: '723',
          quotedAt: new Date(),
          quoteExpiresAt: inOneDay(),
          statusHistory: {
            create: {
              fromStatus: 'requested',
              toStatus: 'quoted',
              changedById: adminId,
              note: 'Private note',
            },
          },
          ...data,
        },
      });
      return { id, orderNumber };
    }
    const pay = (
      orderId: number,
      data: Partial<Prisma.PaymentUncheckedCreateInput>,
    ) =>
      prisma.payment.create({
        data: {
          orderId,
          type: 'deposit',
          expectedEgp: '723',
          instapayReference: `${orderId}-${Math.random()}`,
          screenshotId: 'test-screenshot',
          ...data,
        },
      });

    it('shows a new request, and nothing private', async () => {
      const orderNumber = await placeOrder();
      // Exactly this and nothing else: no name, address, rate, AED price or
      // suggested price.
      expect(await trackOrder(orderNumber)).toEqual({
        orderNumber,
        status: 'requested',
        quoteExpired: false,
        timeline: [{ status: 'requested', at: expect.any(String) as string }],
        items: [
          {
            description: null,
            sheinUrl: DRESS.sheinUrl,
            size: 'M',
            color: 'Pink',
            quantity: 1,
            removedQuantity: 0,
            removedReason: null,
            priceEachEgp: null,
            lineTotalEgp: null,
          },
          {
            description: null,
            sheinUrl: BAG.sheinUrl,
            size: null,
            color: null,
            quantity: 2,
            removedQuantity: 0,
            removedReason: null,
            priceEachEgp: null,
            lineTotalEgp: null,
          },
        ],
        price: null,
        deliveryMethod: null,
        deliveryChoice: null,
        paidEgp: '0.00',
        refundedEgp: '0.00',
        balanceEgp: null,
        paymentInReview: false,
        rejectedPayment: null,
        paymentDue: null,
      });
    });

    it('shows the confirmed price and where to pay the deposit', async () => {
      const placeholder = 'placeholder@example';
      await prisma.setting.create({
        data: { key: 'instapay_address', value: placeholder },
      });
      const { orderNumber } = await quotedOrder();
      const tracked = await trackOrder(orderNumber);
      expect(tracked).toMatchObject({
        status: 'quoted',
        timeline: [{ status: 'requested' }, { status: 'quoted' }],
        price: {
          itemsTotalEgp: '2410.00',
          deliveryFeeEgp: null,
          totalEgp: '2410.00',
          depositEgp: '723.00',
          expiresAt: expect.any(String) as string,
        },
        balanceEgp: '2410.00',
        paymentDue: {
          type: 'deposit',
          amountEgp: '723.00',
          instapayAddress: placeholder,
        },
      });
      expect(JSON.stringify(tracked)).not.toContain('Private note');
    });

    it('shows what each item costs, and what was taken off', async () => {
      const { id, orderNumber } = await quotedOrder();
      const [dress, bag] = await prisma.orderItem.findMany({
        where: { orderId: id },
        orderBy: { id: 'asc' },
      });
      await prisma.orderItem.update({
        where: { id: dress.id },
        data: { lineTotalEgp: '1320' },
      });
      await prisma.orderItem.update({
        where: { id: bag.id },
        data: {
          lineTotalEgp: '1090',
          removedQuantity: 1,
          removedReason: 'out_of_stock',
        },
      });
      expect(await trackOrder(orderNumber)).toMatchObject({
        items: [
          { lineTotalEgp: '1320.00', removedQuantity: 0 },
          {
            lineTotalEgp: '1090.00',
            removedQuantity: 1,
            removedReason: 'out_of_stock',
          },
        ],
      });
    });

    it('works before there is an InstaPay address', async () => {
      const { orderNumber } = await quotedOrder();
      expect(await trackOrder(orderNumber)).toMatchObject({
        paymentDue: { type: 'deposit', instapayAddress: null },
      });
    });

    it('asks for no payment once the quote expires', async () => {
      const { orderNumber } = await quotedOrder({
        quoteExpiresAt: oneDayAgo(),
      });
      expect(await trackOrder(orderNumber)).toMatchObject({
        status: 'quoted',
        quoteExpired: true,
        paymentDue: null,
      });
    });

    it('counts a payment only once it is confirmed', async () => {
      const { id, orderNumber } = await quotedOrder({
        quoteExpiresAt: oneDayAgo(),
      });
      const { id: paymentId } = await pay(id, {});
      expect(await trackOrder(orderNumber)).toMatchObject({
        quoteExpired: false,
        paidEgp: '0.00',
        paymentInReview: true,
        paymentDue: null,
      });

      await prisma.payment.update({
        where: { id: paymentId },
        data: { status: 'confirmed', confirmedEgp: '700' },
      });
      expect(await trackOrder(orderNumber)).toMatchObject({
        quoteExpired: false,
        paidEgp: '700.00',
        balanceEgp: '1710.00',
        paymentInReview: false,
        paymentDue: { type: 'deposit', amountEgp: '23.00' },
      });
    });

    it('asks for the balance when the order reaches the customer', async () => {
      const { id, orderNumber } = await quotedOrder({ status: 'arrived' });
      await pay(id, { status: 'confirmed', confirmedEgp: '723' });
      expect(await trackOrder(orderNumber)).toMatchObject({
        balanceEgp: '1687.00',
        paymentDue: null,
      });

      await prisma.order.update({
        where: { id },
        data: { status: 'out_for_delivery' },
      });
      expect(await trackOrder(orderNumber)).toMatchObject({
        paymentDue: { type: 'balance', amountEgp: '1687.00' },
      });
    });

    it('shows money owed back on a cancelled order, then refunded', async () => {
      const { id, orderNumber } = await quotedOrder({ status: 'cancelled' });
      await pay(id, { status: 'confirmed', confirmedEgp: '723' });
      expect(await trackOrder(orderNumber)).toMatchObject({
        balanceEgp: '-723.00',
        paymentDue: null,
      });

      await prisma.refund.create({
        data: {
          orderId: id,
          amountEgp: '723',
          reason: 'Out of stock',
          instapayReference: 'test-refund',
          refundedById: adminId,
        },
      });
      expect(await trackOrder(orderNumber)).toMatchObject({
        paidEgp: '723.00',
        refundedEgp: '723.00',
        balanceEgp: '0.00',
      });
    });

    it('accepts the number and phone however they are typed', async () => {
      const orderNumber = await placeOrder();
      await track({
        orderNumber: ` ${orderNumber.toLowerCase()} `,
        phone: '0020 10 1234 5678',
      }).expect(200);
    });

    it('gives the same answer whether the number or the phone is wrong', async () => {
      const orderNumber = await placeOrder();
      for (const body of [
        { orderNumber, phone: '01112345678' },
        { orderNumber, phone: 'not a phone' },
        { orderNumber, phone: '' },
        { orderNumber: 'GG-000000', phone: PHONE },
        { orderNumber: '%', phone: PHONE },
        { orderNumber: 'GG-\0', phone: PHONE },
      ]) {
        await track(body).expect(404, NOT_FOUND);
      }
    });

    it.each([
      ['no phone', { orderNumber: 'GG-7K4M2Q' }],
      ['no number', { phone: PHONE }],
      ['a search instead of text', { orderNumber: { not: '' }, phone: PHONE }],
    ])('refuses %s', async (_name, body) => {
      await track(body).expect(400);
    });

    it('cannot be used with the phone in the web address', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orders/track?number=GG-7K4M2Q&phone=${PHONE}`)
        .expect(404);
    });
  });

  describe('request limits', () => {
    it.each([
      ['/orders', 10],
      ['/orders/track', 20],
    ])('stops one visitor on %s after %i requests', async (path, limit) => {
      const visitor = newVisitor();
      for (let i = 0; i < limit; i++) {
        await post(path, {}, visitor).expect(400);
      }
      await post(path, {}, visitor).expect(429);
      // Another visitor is not affected.
      await post(path, {}).expect(400);
      // The proxy adds the last address. The ones before it can be made up.
      await post(path, {}, `203.0.113.9, ${visitor}`).expect(429);
    });
  });

  describe('POST /orders/:number/delivery', () => {
    async function arrivedOrder(city: 'alexandria' | 'cairo' = 'alexandria') {
      const orderNumber = await placeOrder({ ...ORDER, city });
      await prisma.order.update({
        where: { orderNumber },
        data: {
          status: 'arrived',
          itemsTotalEgp: '2410',
          totalEgp: '2410',
          depositEgp: '723',
          quotedAt: new Date(),
          quoteExpiresAt: new Date(),
        },
      });
      return orderNumber;
    }
    const courier = { deliveryMethod: 'courier', address: '1 Test Street' };
    const pickup = { deliveryMethod: 'pickup' };
    const choose = (orderNumber: string, choice: object) =>
      post(`/orders/${orderNumber}/delivery`, { phone: PHONE, ...choice });

    it('adds the fee to the balance, and never shows the address', async () => {
      const orderNumber = await arrivedOrder();
      expect(await trackOrder(orderNumber)).toMatchObject({
        deliveryMethod: null,
        deliveryChoice: { courierFeeEgp: '70.00' },
        balanceEgp: '2410.00',
      });
      const { body } = (await choose(orderNumber, courier).expect(200)) as {
        body: unknown;
      };
      expect(body).toMatchObject({
        deliveryMethod: 'courier',
        price: { deliveryFeeEgp: '70.00', totalEgp: '2480.00' },
        balanceEgp: '2480.00',
        // Nothing to pay until it goes out.
        paymentDue: null,
      });
      expect(JSON.stringify(body)).not.toContain('Test Street');
      expect(
        await prisma.order.findUniqueOrThrow({ where: { orderNumber } }),
      ).toMatchObject({ address: '1 Test Street' });
    });

    it('can change to a free pickup, which keeps no address', async () => {
      const orderNumber = await arrivedOrder();
      await choose(orderNumber, courier).expect(200);
      const { body } = (await choose(orderNumber, {
        ...pickup,
        address: 'Street',
      }).expect(200)) as { body: unknown };
      expect(body).toMatchObject({
        deliveryMethod: 'pickup',
        price: { deliveryFeeEgp: '0.00', totalEgp: '2410.00' },
      });
      expect(
        await prisma.order.findUniqueOrThrow({ where: { orderNumber } }),
      ).toMatchObject({ address: null });
    });

    it('offers only pickup in Cairo until the fee is set', async () => {
      const orderNumber = await arrivedOrder('cairo');
      expect(await trackOrder(orderNumber)).toMatchObject({
        deliveryChoice: { courierFeeEgp: null },
      });
      await choose(orderNumber, courier).expect(409);
      await choose(orderNumber, pickup).expect(200);
      await prisma.order.update({
        where: { orderNumber },
        data: { courierFeeEgp: '190' },
      });
      await choose(orderNumber, courier).expect(200);
      expect(await trackOrder(orderNumber)).toMatchObject({
        price: { deliveryFeeEgp: '190.00', totalEgp: '2600.00' },
      });
    });

    it.each(['ordered', 'ready_for_pickup', 'delivered'] as const)(
      'refuses when the order is %s',
      async (status) => {
        const orderNumber = await arrivedOrder();
        await choose(orderNumber, pickup).expect(200);
        await prisma.order.update({
          where: { orderNumber },
          data: { status },
        });
        await choose(orderNumber, courier).expect(409);
        expect(await trackOrder(orderNumber)).toMatchObject({
          deliveryMethod: 'pickup',
          deliveryChoice: null,
        });
      },
    );

    it('gives a stranger the usual answer', async () => {
      const orderNumber = await arrivedOrder();
      const choice = { ...pickup, phone: '01112345678' };
      await choose(orderNumber, choice).expect(404, NOT_FOUND);
      await choose('GG-AAAAAA', pickup).expect(404, NOT_FOUND);
    });

    it.each([
      ['no method', {}],
      ['another method', { deliveryMethod: 'post' }],
      ['no address for a courier', { deliveryMethod: 'courier' }],
      ['a blank address', { ...courier, address: ' ' }],
      ['a fee', { ...pickup, courierFeeEgp: '0' }],
    ])('refuses %s', async (_name, choice) => {
      await choose(await arrivedOrder(), choice).expect(400);
    });
  });
});
