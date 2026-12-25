import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { orderMaker, payment, SETTINGS } from './test-orders';

const PHONE = '01012345678';
// Made up, in the form the SHEIN app shares. A cart and a single product look
// the same, so only the customer can say which one it is.
const APP_LINKS = [
  'https://onelink.shein.com/65/abc123def456?shc=2_AbCdEfGhIjKlM',
  'https://onelink.shein.com/65/def456abc123?shc=2_NoPqRsTuVwXyZ',
];
const CART = {
  contactName: 'Test Customer',
  contactPhone: PHONE,
  city: 'alexandria',
  cartUrl: APP_LINKS[0],
};
/** The dress and the bag from the approved design, as Karen types them. */
const DRESS = {
  description: 'Pink summer dress',
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  size: 'M',
  color: 'Pink',
  quantity: 1,
  originalPriceAed: '100',
  discountedPriceAed: '50',
};
const BAG = {
  description: 'Black shoulder bag',
  quantity: 2,
  originalPriceAed: '60',
  discountedPriceAed: '60',
};

interface AdminOrder {
  id: number;
  status: string;
  items: { id: number; suggestedUnitPriceEgp: string }[];
}

/** An order sent as a SHEIN cart link, whose items Karen enters. */
describe('Cart orders (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let token: string;
  let orders: ReturnType<typeof orderMaker>;
  let visitors = 0;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('cart_orders'));
    adminId = await createAdmin(prisma);
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    orders = orderMaker(prisma, () => rate.id);
    // One proxy, so every request can come from a new visitor.
    process.env.TRUSTED_PROXIES = '1';
    app = await startTestApp(url);
    token = await logIn(app);
  });

  afterAll(async () => {
    delete process.env.TRUSTED_PROXIES;
    await app.close();
    await prisma.$disconnect();
  });

  const place = (body: object, key: string = randomUUID()) =>
    request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('X-Forwarded-For', `10.0.0.${++visitors}`)
      .set('Idempotency-Key', key)
      .send(body);
  const admin = (method: 'get' | 'post' | 'put', path: string, body = {}) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/${path}`)
      .set('Authorization', token)
      .send(body);
  const track = (orderNumber: string) =>
    bodyOf(
      request(app.getHttpServer())
        .post('/api/v1/orders/track')
        .set('X-Forwarded-For', `10.0.0.${++visitors}`)
        .send({ orderNumber, phone: PHONE })
        .expect(200),
    );

  /** Places a cart order and returns its id and number. */
  async function placeCart() {
    const { body } = (await place(CART).expect(201)) as {
      body: { orderNumber: string };
    };
    return prisma.order.findUniqueOrThrow({
      where: { orderNumber: body.orderNumber },
      select: { id: true, orderNumber: true },
    });
  }
  const enter = (id: number, items: object[]) =>
    admin('put', `orders/${id}/cart-items`, { items });
  async function enterItems(id: number, items: object[] = [DRESS, BAG]) {
    return (await enter(id, items).expect(200)).body as AdminOrder;
  }
  const confirm = (id: number, { items: [dress, bag] }: AdminOrder) =>
    admin('post', `orders/${id}/confirm-price`, {
      items: [
        { id: dress.id, isHeavy: false },
        {
          id: bag.id,
          isHeavy: true,
          unitPriceEgp: '990',
          heavySurchargeEgp: '100',
        },
      ],
    });

  it('goes from a cart link to a price for every item', async () => {
    const { id, orderNumber } = await placeCart();
    expect(await bodyOf(admin('get', `orders/${id}`))).toMatchObject({
      cartUrl: CART.cartUrl,
      estimatedItemsEgp: null,
      items: [],
    });
    expect(await track(orderNumber)).toMatchObject({ price: null, items: [] });

    const entered = await enterItems(id);
    expect(entered).toMatchObject({
      status: 'requested',
      // 1,320 for the dress and 990 for each of the two bags.
      estimatedItemsEgp: '3300.00',
      items: [
        { ...DRESS, originalPriceAed: '100.00', discountedPriceAed: '50.00' },
        {
          description: BAG.description,
          sheinUrl: null,
          size: null,
          quantity: 2,
          suggestedUnitPriceEgp: '990.00',
        },
      ],
    });
    // Karen has not confirmed anything yet.
    expect(await track(orderNumber)).toMatchObject({
      price: null,
      items: [
        { description: DRESS.description, priceEachEgp: null },
        { description: BAG.description, priceEachEgp: null },
      ],
    });

    await confirm(id, entered).expect(200);
    expect(await track(orderNumber)).toMatchObject({
      status: 'quoted',
      price: { itemsTotalEgp: '3500.00', depositEgp: '1050.00' },
      items: [
        {
          description: DRESS.description,
          sheinUrl: DRESS.sheinUrl,
          size: 'M',
          color: 'Pink',
          quantity: 1,
          removedQuantity: 0,
          priceEachEgp: '1320.00',
          lineTotalEgp: '1320.00',
        },
        {
          description: BAG.description,
          sheinUrl: null,
          size: null,
          color: null,
          quantity: 2,
          removedQuantity: 0,
          // With the 100 EGP for a heavy item.
          priceEachEgp: '1090.00',
          lineTotalEgp: '2180.00',
        },
      ],
    });
  });

  describe('POST /orders with a cart', () => {
    it.each(APP_LINKS)('takes the app link %s', async (cartUrl) => {
      await place({ ...CART, cartUrl }).expect(201);
    });

    it('returns the first order when it is sent twice', async () => {
      const key = randomUUID();
      const first = await place(CART, key).expect(201);
      await place(CART, key).expect(201, first.body as object);
      await place({ ...CART, cartUrl: APP_LINKS[1] }, key).expect(422);
    });

    const item = {
      sheinUrl: DRESS.sheinUrl,
      quantity: 1,
    };
    it.each([
      ['neither a cart nor items', { cartUrl: undefined }],
      ['both a cart and items', { items: [item] }],
      ['a cart and an empty list', { items: [] }],
      ['no cart, sent as null', { cartUrl: null }],
      ['a cart on another site', { cartUrl: 'https://shein.example.com/1' }],
      ['an item with a description', { cartUrl: undefined, items: [DRESS] }],
    ])('refuses %s', async (_name, change) => {
      const before = await prisma.order.count();
      await place({ ...CART, ...change }).expect(400);
      expect(await prisma.order.count()).toBe(before);
    });
  });

  describe('PUT /admin/orders/:id/cart-items', () => {
    it('replaces the whole list each time', async () => {
      const { id } = await placeCart();
      await enterItems(id);
      expect(await enterItems(id, [BAG])).toMatchObject({
        estimatedItemsEgp: '1980.00',
        items: [{ description: BAG.description }],
      });
      expect(await prisma.orderItem.count({ where: { orderId: id } })).toBe(1);
    });

    it('takes a confirmed price back, so it is confirmed again', async () => {
      const { id, orderNumber } = await placeCart();
      await confirm(id, await enterItems(id)).expect(200);
      const changed = await enterItems(id);
      expect(changed).toMatchObject({
        status: 'requested',
        price: null,
        balanceEgp: null,
        history: [
          { toStatus: 'requested' },
          { toStatus: 'quoted' },
          {
            fromStatus: 'quoted',
            toStatus: 'requested',
            changedBy: 'owner@example.com',
          },
        ],
      });
      // The customer cannot pay the old price.
      expect(await track(orderNumber)).toMatchObject({
        price: null,
        items: [{ lineTotalEgp: null }, { lineTotalEgp: null }],
        paymentDue: null,
      });
      await confirm(id, changed).expect(200);
    });

    it('uses today’s rate if the quote ran out', async () => {
      const { id } = await placeCart();
      await confirm(id, await enterItems(id)).expect(200);
      await prisma.order.update({
        where: { id },
        data: { quoteExpiresAt: new Date(Date.now() - 1000) },
      });
      const newRate = await prisma.exchangeRate.create({
        data: { aedToEgp: '20', setById: adminId },
      });
      try {
        expect(await enterItems(id)).toMatchObject({
          aedToEgp: '20',
          estimatedItemsEgp: '4000.00',
          items: [{ suggestedUnitPriceEgp: '1600.00' }, {}],
        });
      } finally {
        await prisma.exchangeRate.update({
          where: { id: newRate.id },
          data: { aedToEgp: '16.5' },
        });
      }
    });

    it('refuses once money was sent, and changes nothing', async () => {
      const { id } = await placeCart();
      await confirm(id, await enterItems(id)).expect(200);
      const sent = await prisma.payment.create({
        data: payment(id, { status: 'pending', confirmedEgp: null }),
      });
      await enter(id, [BAG]).expect(409);
      await prisma.payment.update({
        where: { id: sent.id },
        data: { status: 'confirmed', confirmedEgp: '1050' },
      });
      await prisma.order.update({
        where: { id },
        data: { status: 'deposit_paid' },
      });
      await enter(id, [BAG]).expect(409);
      expect(await prisma.orderItem.count({ where: { orderId: id } })).toBe(2);
    });

    it('refuses an order that was not sent as a cart', async () => {
      const { id } = await orders.requested();
      await enter(id, [BAG]).expect(409);
      expect(await prisma.orderItem.count({ where: { orderId: id } })).toBe(2);
    });

    it('keeps one whole list when two are saved at the same moment', async () => {
      const { id } = await placeCart();
      const answers = await Promise.all([
        enter(id, [DRESS, BAG]),
        enter(id, [DRESS, BAG]),
      ]);
      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      expect(await prisma.orderItem.count({ where: { orderId: id } })).toBe(2);
    });

    it('says when there is no such order', () =>
      enter(999999, [BAG]).expect(404));

    it.each([
      ['no description', [{ ...BAG, description: undefined }]],
      ['a blank description', [{ ...BAG, description: ' ' }]],
      ['a long description', [{ ...BAG, description: 'a'.repeat(201) }]],
      ['a link to another site', [{ ...BAG, sheinUrl: 'https://example.com' }]],
      ['no price', [{ ...BAG, originalPriceAed: undefined }]],
      ['a price of zero', [{ ...BAG, discountedPriceAed: '0' }]],
      ['a negative price', [{ ...BAG, discountedPriceAed: '-5' }]],
      ['a price not a number', [{ ...BAG, originalPriceAed: 'NaN' }]],
      ['a price written as 1e2', [{ ...BAG, originalPriceAed: '1e2' }]],
      ['three decimals', [{ ...BAG, originalPriceAed: '100.005' }]],
      ['a price above the limit', [{ ...BAG, originalPriceAed: '10000' }]],
      ['a price sent as a number', [{ ...BAG, originalPriceAed: 100 }]],
      ['a discounted price too high', [{ ...BAG, discountedPriceAed: '61' }]],
      ['a price in EGP', [{ ...BAG, unitPriceEgp: '1' }]],
      ['no items', []],
      ['too many items', Array<object>(51).fill(BAG)],
    ])('refuses %s', async (_name, items) => {
      const { id } = await placeCart();
      await enter(id, items).expect(400);
    });
  });

  it('cannot be priced before its items are entered', async () => {
    const { id } = await placeCart();
    const response = await admin('post', `orders/${id}/confirm-price`, {
      items: [{ id: 1, isHeavy: false }],
    }).expect(409);
    expect(response.body).toMatchObject({
      message: 'Enter the items of the cart first.',
    });
  });

  it('can be cancelled before its items are entered', async () => {
    const { id } = await placeCart();
    await admin('post', `orders/${id}/status`, { status: 'cancelled' }).expect(
      200,
    );
  });

  it('gives the cart link where an item has no link of its own', async () => {
    const { id } = await placeCart();
    await confirm(id, await enterItems(id)).expect(200);
    const batch = await prisma.batch.create({
      data: { name: 'January', orderDate: new Date('2027-01-10') },
    });
    await prisma.order.update({
      where: { id },
      data: { status: 'deposit_paid', batchId: batch.id },
    });
    const lines = [
      {
        description: DRESS.description,
        sheinUrl: DRESS.sheinUrl,
        cartUrl: CART.cartUrl,
      },
      {
        description: BAG.description,
        sheinUrl: null,
        cartUrl: CART.cartUrl,
      },
    ];
    expect(
      await bodyOf(admin('get', `batches/${batch.id}/shopping-list`)),
    ).toMatchObject({ items: lines });
    expect(
      await bodyOf(admin('get', `batches/${batch.id}/profit`)),
    ).toMatchObject({ items: lines });
  });
});
