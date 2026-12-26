import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { EmailSender } from '../src/alerts/email-sender';
import type { PrismaClient } from '../src/generated/prisma/client';
import { ADMIN, bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { DAY, SETTINGS } from './test-orders';

const PHONE = '01012345678';
/** The dress and the heavy bag from the approved design: 1,320 and 1,090. */
const DRESS = {
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  size: 'M',
  color: 'Pink',
  quantity: 1,
  isHeavy: false,
  originalPriceAed: '100',
  discountedPriceAed: '50',
};
const BAG = {
  sheinUrl: 'https://ar.shein.com/bag-p-2.html',
  quantity: 1,
  isHeavy: true,
  originalPriceAed: '60',
  discountedPriceAed: '60',
  unitPriceEgp: '990',
  heavySurchargeEgp: '100',
};
const ORDER = {
  contactName: 'Test Customer',
  contactPhone: PHONE,
  city: 'alexandria',
  items: [DRESS, BAG],
  depositPaidEgp: '0',
};
const CART_URL = 'https://onelink.shein.com/65/abc123def456?shc=2_AbCdEfGh';

interface Added {
  id: number;
  orderNumber: string;
  payments: { id: number }[];
}

/** Alerts are on, so a test can see that none is made. */
class SilentSender extends EmailSender {
  async send(): Promise<void> {}
}

/** Customer orders that Karen adds, with their price and deposit. */
describe('Orders added by the admin (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let token: string;
  let batchId: number;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('added_orders'));
    const adminId = await createAdmin(prisma);
    await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    const batch = await prisma.batch.create({
      data: { name: 'Next', orderDate: new Date(Date.now() + 7 * DAY) },
    });
    batchId = batch.id;
    app = await startTestApp(url, { emailSender: new SilentSender() });
    token = await logIn(app);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const admin = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body = {},
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/${path}`)
      .set('Authorization', token)
      .send(body);
  const add = (body: object, key: string = randomUUID()) =>
    admin('post', 'orders', body).set('Idempotency-Key', key);
  const added = async (change: object = {}) =>
    (await add({ ...ORDER, ...change }).expect(201)).body as Added;
  const track = ({ orderNumber }: Added) =>
    bodyOf(
      request(app.getHttpServer())
        .post('/api/v1/orders/track')
        .send({ orderNumber, phone: PHONE })
        .expect(200),
    );
  const message = (response: { body: unknown }) =>
    (response.body as { message: unknown }).message;

  describe('with no deposit', () => {
    it('goes ahead at once, and everything is paid at the end', async () => {
      const order = await added();
      expect(order).toMatchObject({
        status: 'deposit_paid',
        contactPhone: '+201012345678',
        cartUrl: null,
        batch: { id: batchId },
        price: { itemsTotalEgp: '2410.00', depositEgp: '0.00' },
        paidEgp: '0.00',
        balanceEgp: '2410.00',
        payments: [],
        items: [
          {
            sheinUrl: DRESS.sheinUrl,
            size: 'M',
            color: 'Pink',
            isHeavy: false,
            originalPriceAed: '100.00',
            discountedPriceAed: '50.00',
            chargedPriceAed: '80.00',
            unitPriceEgp: '1320.00',
            lineTotalEgp: '1320.00',
          },
          {
            sheinUrl: BAG.sheinUrl,
            isHeavy: true,
            unitPriceEgp: '990.00',
            heavySurchargeEgp: '100.00',
            lineTotalEgp: '1090.00',
          },
        ],
        history: [
          { fromStatus: null, toStatus: 'requested', changedBy: ADMIN.email },
          {
            fromStatus: 'requested',
            toStatus: 'quoted',
            changedBy: ADMIN.email,
          },
          { toStatus: 'deposit_paid', note: 'No deposit needed' },
        ],
      });
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        balanceEgp: '2410.00',
        paymentDue: null,
      });
    });

    it('can be asked for the usual deposit after all', async () => {
      const order = await added();
      await admin('post', `orders/${order.id}/ask-deposit`).expect(200);
      expect(await track(order)).toMatchObject({
        status: 'quoted',
        paymentDue: { type: 'deposit', amountEgp: '723.00' },
      });
    });

    it('gives the customer 24 hours to pay', async () => {
      const { id } = await added();
      const { quotedAt, quoteExpiresAt } = await prisma.order.findUniqueOrThrow(
        { where: { id } },
      );
      expect(quoteExpiresAt!.getTime() - quotedAt!.getTime()).toBe(DAY);
    });

    it('sends no email, because Karen already knows', async () => {
      const { id } = await added();
      expect(await prisma.emailAlert.count({ where: { orderId: id } })).toBe(0);
    });

    it('passes on another discount for this order', async () => {
      expect(
        await added({ items: [DRESS], discountLimitPercent: '50' }),
      ).toMatchObject({
        discountLimitPercent: '50',
        price: { itemsTotalEgp: '825.00' },
      });
    });
  });

  describe('with a deposit that is paid', () => {
    it('goes ahead, and the rest is the total less what was paid', async () => {
      const order = await added({ depositPaidEgp: '500' });
      expect(order).toMatchObject({
        status: 'deposit_paid',
        batch: { id: batchId },
        price: { totalEgp: '2410.00', depositEgp: '500.00' },
        paidEgp: '500.00',
        balanceEgp: '1910.00',
        payments: [
          {
            type: 'deposit',
            status: 'confirmed',
            // The usual deposit, which undoing this payment brings back.
            expectedEgp: '723.00',
            confirmedEgp: '500.00',
            instapayReference: null,
            hasScreenshot: false,
            reviewedBy: ADMIN.email,
          },
        ],
        history: [
          { toStatus: 'requested' },
          { toStatus: 'quoted' },
          { toStatus: 'deposit_paid', changedBy: ADMIN.email },
        ],
      });
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        paidEgp: '500.00',
        balanceEgp: '1910.00',
        paymentDue: null,
      });
    });

    it('takes the whole amount, but not more', async () => {
      expect(await added({ depositPaidEgp: '2410' })).toMatchObject({
        status: 'deposit_paid',
        balanceEgp: '0.00',
      });
      const before = await prisma.order.count();
      const refused = await add({
        ...ORDER,
        depositPaidEgp: '2410.01',
      }).expect(409);
      expect(message(refused)).toBe(
        'The deposit cannot be more than the total: 2410.00 EGP.',
      );
      expect(await prisma.order.count()).toBe(before);
    });

    it('can be undone and confirmed again', async () => {
      const { id, payments } = await added({ depositPaidEgp: '500' });
      await admin('post', `payments/${payments[0].id}/reopen`).expect(200);
      expect(await bodyOf(admin('get', `orders/${id}`))).toMatchObject({
        status: 'quoted',
        price: { depositEgp: '723.00' },
        paidEgp: '0.00',
      });
      await admin('post', `payments/${payments[0].id}/confirm`, {
        confirmedEgp: '500',
      }).expect(200);
      expect(await bodyOf(admin('get', `orders/${id}`))).toMatchObject({
        status: 'deposit_paid',
        paidEgp: '500.00',
      });
    });

    it('has no screenshot to open', async () => {
      const { payments } = await added({ depositPaidEgp: '500' });
      await admin('get', `payments/${payments[0].id}/screenshot`).expect(404);
    });

    it('can be deleted', async () => {
      const { id } = await added({ depositPaidEgp: '500' });
      await admin('delete', `orders/${id}?evenIfPaid=true`).expect(204);
      expect(await prisma.order.count({ where: { id } })).toBe(0);
    });
  });

  describe('from a cart', () => {
    const CART = {
      ...ORDER,
      cartUrl: CART_URL,
      items: [
        { ...DRESS, sheinUrl: undefined, description: 'Pink summer dress' },
        { ...BAG, description: 'Black shoulder bag' },
      ],
    };

    it('keeps the cart link and what each item is', async () => {
      expect(await added(CART)).toMatchObject({
        status: 'deposit_paid',
        cartUrl: CART_URL,
        // Both items at SHEIN's price, before the extra for the bag.
        estimatedItemsEgp: '2310.00',
        items: [
          { description: 'Pink summer dress', sheinUrl: null },
          { description: 'Black shoulder bag', sheinUrl: BAG.sheinUrl },
        ],
      });
    });

    it('needs to know what each item is', async () => {
      await add({ ...CART, items: [DRESS] }).expect(400);
    });
  });

  describe('without a mobile number', () => {
    const track = (orderNumber: string, phone: unknown) =>
      request(app.getHttpServer())
        .post('/api/v1/orders/track')
        .send({ orderNumber, phone });

    it('goes ahead, but nobody can track it', async () => {
      const order = await added({ contactPhone: undefined });
      expect(order).toMatchObject({
        status: 'deposit_paid',
        batch: { id: batchId },
        contactPhone: null,
      });
      for (const phone of ['', ' ', '0', 'null', 'undefined', PHONE]) {
        expect((await track(order.orderNumber, phone)).status).toBe(404);
      }
      for (const phone of [null, undefined]) {
        expect((await track(order.orderNumber, phone)).status).toBe(400);
      }
      expect(
        await bodyOf(admin('get', `orders?search=${order.orderNumber}`)),
      ).toMatchObject({ orders: [{ contactPhone: null }] });
    });

    it('can be tracked once the number is added', async () => {
      const { id, orderNumber } = await added({ contactPhone: undefined });
      await admin('patch', `orders/${id}`, { contactPhone: PHONE }).expect(200);
      expect((await track(orderNumber, PHONE)).status).toBe(200);
    });

    it('lists its payment', async () => {
      const { id } = await added({
        contactPhone: undefined,
        depositPaidEgp: '500',
      });
      const { payments } = (await bodyOf(admin('get', 'payments'))) as {
        payments: { order: { id: number } }[];
      };
      expect(payments.find(({ order }) => order.id === id)).toMatchObject({
        order: { contactPhone: null },
      });
    });
  });

  it('makes one order when it is sent twice', async () => {
    const key = randomUUID();
    const body = { ...ORDER, depositPaidEgp: '500' };
    const [first, second] = await Promise.all([add(body, key), add(body, key)]);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect((second.body as Added).id).toBe((first.body as Added).id);
    expect(
      await prisma.payment.count({
        where: { orderId: (first.body as Added).id },
      }),
    ).toBe(1);
    await add({ ...body, depositPaidEgp: '600' }, key).expect(422);
  });

  it.each([
    ['no name', { contactName: ' ' }],
    ['a phone that is not an Egyptian mobile', { contactPhone: '123' }],
    ['another city', { city: 'giza' }],
    ['no items', { items: [] }],
    ['an item without a link', { items: [{ ...DRESS, sheinUrl: undefined }] }],
    [
      'a link to another site',
      { items: [{ ...DRESS, sheinUrl: 'https://example.com' }] },
    ],
    [
      'an item without SHEIN’s price',
      {
        items: [
          {
            ...DRESS,
            originalPriceAed: undefined,
            discountedPriceAed: undefined,
          },
        ],
      },
    ],
    [
      'a discounted price above the original',
      { items: [{ ...DRESS, discountedPriceAed: '101' }] },
    ],
    [
      'a typed price on an item that is not heavy',
      { items: [{ ...DRESS, unitPriceEgp: '900' }] },
    ],
    [
      'a heavy item without a price',
      { items: [{ ...BAG, unitPriceEgp: undefined }] },
    ],
    ['no word on the deposit', { depositPaidEgp: undefined }],
    ['a deposit that is not a number', { depositPaidEgp: 'yes' }],
  ])('refuses %s', async (_name, change) => {
    const before = await prisma.order.count();
    await add({ ...ORDER, ...change }).expect(400);
    expect(await prisma.order.count()).toBe(before);
  });

  it('needs an Idempotency-Key', () =>
    admin('post', 'orders', ORDER).expect(400));

  describe('POST /admin/orders/:id/payments', () => {
    let batchId: number;
    beforeAll(async () => {
      const batch = await prisma.batch.create({
        data: { name: 'Soonest', orderDate: new Date(Date.now() + 2 * DAY) },
      });
      batchId = batch.id;
    });

    const record = (id: number, amountEgp: string, key = randomUUID()) =>
      admin('post', `orders/${id}/payments`, { amountEgp }).set(
        'Idempotency-Key',
        key,
      );
    const recorded = (id: number, amountEgp: string) =>
      bodyOf(record(id, amountEgp).expect(201));
    const undo = async (id: number) => {
      const { payments } = (await bodyOf(
        admin('get', `orders/${id}`),
      )) as Added;
      await admin('post', `payments/${payments.at(-1)!.id}/reopen`).expect(200);
      return bodyOf(admin('get', `orders/${id}`));
    };
    /** One that still waits for its deposit, in no batch. */
    const waiting = async () => {
      const order = await added();
      await admin('post', `orders/${order.id}/ask-deposit`).expect(200);
      await prisma.order.update({
        where: { id: order.id },
        data: { batchId: null },
      });
      return order;
    };
    const setStatus = (
      id: number,
      status: 'ordered' | 'out_for_delivery' | 'cancelled',
    ) => prisma.order.update({ where: { id }, data: { status } });

    it('counts a deposit, and puts the order in the next batch', async () => {
      const order = await waiting();
      const body = await recorded(order.id, '723');
      expect(body).toMatchObject({
        status: 'deposit_paid',
        batch: { id: batchId },
        paidEgp: '723.00',
        balanceEgp: '1687.00',
        payments: [
          {
            type: 'deposit',
            status: 'confirmed',
            confirmedEgp: '723.00',
            instapayReference: null,
            hasScreenshot: false,
            reviewedBy: ADMIN.email,
          },
        ],
      });
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        balanceEgp: '1687.00',
        paymentDue: null,
      });
    });

    it('takes another amount as the deposit, until it is undone', async () => {
      const { id } = await waiting();
      const body = await recorded(id, '500');
      expect(body).toMatchObject({
        status: 'deposit_paid',
        batch: { id: batchId },
        price: { depositEgp: '500.00' },
        balanceEgp: '1910.00',
      });
      expect(await undo(id)).toMatchObject({
        status: 'quoted',
        price: { depositEgp: '723.00' },
        paidEgp: '0.00',
        paymentInReview: true,
      });
    });

    it('counts a deposit that came after the time to pay', async () => {
      const { id } = await waiting();
      await prisma.order.update({
        where: { id },
        data: { quoteExpiresAt: new Date(Date.now() - DAY) },
      });
      const body = await recorded(id, '723');
      expect(body).toMatchObject({
        status: 'deposit_paid',
        price: { itemsTotalEgp: '2410.00' },
      });
    });

    it.each(['ordered', 'out_for_delivery'] as const)(
      'counts the rest while the order is %s',
      async (status) => {
        const { id } = await added({ depositPaidEgp: '500' });
        await setStatus(id, status);
        const body = await recorded(id, '1910');
        expect(body).toMatchObject({
          status,
          balanceEgp: '0.00',
          payments: [
            { type: 'deposit' },
            {
              type: 'balance',
              status: 'confirmed',
              expectedEgp: '1910.00',
              confirmedEgp: '1910.00',
            },
          ],
        });
        expect(await undo(id)).toMatchObject({
          status,
          balanceEgp: '1910.00',
          paymentInReview: true,
        });
      },
    );

    it('takes no more than what is still owed', async () => {
      const { id } = await added({ depositPaidEgp: '500' });
      const refused = await record(id, '1910.01').expect(409);
      expect(message(refused)).toBe(
        'No more than the balance can be confirmed: 1910.00 EGP.',
      );
    });

    it('waits until a payment from the customer is checked', async () => {
      const { id } = await added({ depositPaidEgp: '500' });
      await undo(id);
      await record(id, '500').expect(409);
    });

    it('needs a price that is confirmed, and an order that goes on', async () => {
      const { id } = await waiting();
      await prisma.order.update({
        where: { id },
        data: { status: 'requested' },
      });
      await record(id, '100').expect(409);
      await setStatus(id, 'cancelled');
      await record(id, '100').expect(409);
      expect(await prisma.payment.count({ where: { orderId: id } })).toBe(0);
    });

    it('counts once when it is sent twice', async () => {
      const { id } = await waiting();
      const key = randomUUID();
      const both = await Promise.all([
        record(id, '723', key),
        record(id, '723', key),
      ]);
      expect(both.map(({ status }) => status)).toEqual([201, 201]);
      expect(both[1].body).toMatchObject({ paidEgp: '723.00' });
      await record(id, '800', key).expect(422);
      expect(await prisma.payment.count({ where: { orderId: id } })).toBe(1);
    });

    it.each(['0', '-5', 'yes'])('refuses an amount of %s', async (amount) => {
      const { id } = await waiting();
      await record(id, amount).expect(400);
    });

    it('needs an order and an Idempotency-Key', async () => {
      const { id } = await waiting();
      await record(999_999, '100').expect(404);
      await admin('post', `orders/${id}/payments`, {
        amountEgp: '100',
      }).expect(400);
    });
  });

  describe('POST /admin/orders/preview-price', () => {
    const prices = ({
      quantity,
      isHeavy,
      originalPriceAed,
      discountedPriceAed,
    }: typeof DRESS) => ({
      quantity,
      isHeavy,
      originalPriceAed,
      discountedPriceAed,
    });

    it('works out the same prices, and saves nothing', async () => {
      const before = await prisma.order.count();
      expect(
        await bodyOf(
          admin('post', 'orders/preview-price', {
            items: [
              prices(DRESS),
              {
                ...prices(BAG as unknown as typeof DRESS),
                unitPriceEgp: '990',
                heavySurchargeEgp: '100',
              },
            ],
          }).expect(200),
        ),
      ).toEqual({
        aedToEgp: '16.5',
        items: [
          { suggestedUnitPriceEgp: '1320.00', lineTotalEgp: '1320.00' },
          { suggestedUnitPriceEgp: '990.00', lineTotalEgp: '1090.00' },
        ],
        itemsTotalEgp: '2410.00',
        depositEgp: '723.00',
      });
      expect(await prisma.order.count()).toBe(before);
    });

    it('has no total while a price is missing', async () => {
      expect(
        await bodyOf(
          admin('post', 'orders/preview-price', {
            items: [prices(DRESS), { quantity: 1, isHeavy: false }],
          }).expect(200),
        ),
      ).toMatchObject({
        items: [
          { suggestedUnitPriceEgp: '1320.00' },
          { suggestedUnitPriceEgp: null, lineTotalEgp: null },
        ],
        itemsTotalEgp: null,
        depositEgp: null,
      });
    });
  });
});
