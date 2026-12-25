import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import type { OrderStatus } from '../src/generated/prisma/enums';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { DAY, orderMaker, payment, SETTINGS } from './test-orders';

/** What Karen does to one order: price it, change it and move it along. */
describe('Changing orders (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let rateId: number;
  let batchId: number;
  let token: string;
  let orders: ReturnType<typeof orderMaker>;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('order_changes'));
    adminId = await createAdmin(prisma);
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    batchId = (
      await prisma.batch.create({
        data: { name: 'January', orderDate: new Date('2027-01-10') },
      })
    ).id;
    orders = orderMaker(prisma, () => rateId);
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    rateId = (
      await prisma.exchangeRate.create({
        data: { aedToEgp: '16.5', setById: adminId },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const send = (method: 'get' | 'post' | 'patch', path: string, body = {}) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/orders/${path}`)
      .set('Authorization', token)
      .send(body);
  const history = (orderId: number) =>
    prisma.orderStatusHistory.findMany({
      where: { orderId },
      orderBy: { id: 'asc' },
    });
  const message = (response: { body: unknown }) =>
    String((response.body as { message: unknown }).message);

  describe('POST /admin/orders/:id/confirm-price', () => {
    type Order = Awaited<ReturnType<typeof orders.requested>>;
    /** Prices the dress and the bag as in the approved design. */
    const price = ({ items: [dress, bag] }: Order) => ({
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
    const confirm = (id: number, body: object) =>
      send('post', `${id}/confirm-price`, body);

    it('sets every price and starts the 24 hours', async () => {
      const order = await orders.requested();
      const before = Date.now();
      const body = await bodyOf(confirm(order.id, price(order)).expect(200));
      expect(body).toMatchObject({
        status: 'quoted',
        price: {
          itemsTotalEgp: '2410.00',
          deliveryFeeEgp: null,
          totalEgp: '2410.00',
          depositEgp: '723.00',
        },
        items: [
          {
            chargedPriceAed: '80.00',
            unitPriceEgp: '1320.00',
            heavySurchargeEgp: '0.00',
            lineTotalEgp: '1320.00',
          },
          {
            unitPriceEgp: '990.00',
            heavySurchargeEgp: '100.00',
            lineTotalEgp: '1090.00',
          },
        ],
        history: [
          { toStatus: 'requested' },
          {
            fromStatus: 'requested',
            toStatus: 'quoted',
            changedBy: 'owner@example.com',
          },
        ],
      });
      const { expiresAt } = (body as { price: { expiresAt: string } }).price;
      const lasts = new Date(expiresAt).getTime() - before;
      expect(lasts).toBeGreaterThanOrEqual(DAY);
      expect(lasts).toBeLessThan(DAY + 10_000);
    });

    it('previews the same prices and changes nothing', async () => {
      const order = await orders.requested();
      const [dress, bag] = order.items;
      const preview = (body: object) =>
        send('post', `${order.id}/preview-price`, body);
      const corrected = {
        items: [
          {
            id: dress.id,
            isHeavy: false,
            originalPriceAed: '200',
            discountedPriceAed: '100',
          },
          price(order).items[1],
        ],
        discountLimitPercent: '30',
      };

      expect(await bodyOf(preview(corrected).expect(200))).toEqual({
        aedToEgp: '16.5',
        items: [
          {
            id: dress.id,
            suggestedUnitPriceEgp: '2310.00',
            lineTotalEgp: '2310.00',
          },
          {
            id: bag.id,
            suggestedUnitPriceEgp: '990.00',
            lineTotalEgp: '1090.00',
          },
        ],
        itemsTotalEgp: '3400.00',
        depositEgp: '1020.00',
      });
      expect(await bodyOf(send('get', String(order.id)))).toMatchObject({
        status: 'requested',
        price: null,
        discountLimitPercent: '20',
        items: [{ originalPriceAed: '100.00', unitPriceEgp: null }, {}],
      });
      expect(await history(order.id)).toHaveLength(1);

      expect(
        await bodyOf(confirm(order.id, corrected).expect(200)),
      ).toMatchObject({
        price: { itemsTotalEgp: '3400.00', depositEgp: '1020.00' },
      });
    });

    it('previews at the current rate once a quote ran out', async () => {
      const order = await orders.requested();
      await confirm(order.id, price(order)).expect(200);
      await prisma.order.update({
        where: { id: order.id },
        data: { quoteExpiresAt: new Date(Date.now() - DAY) },
      });
      await prisma.exchangeRate.create({
        data: { aedToEgp: '20', setById: adminId },
      });
      expect(
        await bodyOf(
          send('post', `${order.id}/preview-price`, price(order)).expect(200),
        ),
      ).toMatchObject({
        aedToEgp: '20',
        items: [{ suggestedUnitPriceEgp: '1600.00' }, {}],
      });
    });

    it('takes a discount limit for this order only', async () => {
      const order = await orders.requested();
      const body = await bodyOf(
        confirm(order.id, {
          ...price(order),
          discountLimitPercent: '30',
        }).expect(200),
      );
      expect(body).toMatchObject({
        discountLimitPercent: '30',
        items: [{ chargedPriceAed: '70.00', unitPriceEgp: '1155.00' }, {}],
      });
    });

    it('corrects a wrong heavy mark and wrong SHEIN prices', async () => {
      const order = await orders.requested();
      const [dress, bag] = order.items;
      const body = await bodyOf(
        confirm(order.id, {
          items: [
            { id: dress.id, isHeavy: true, unitPriceEgp: '1500' },
            {
              id: bag.id,
              isHeavy: false,
              originalPriceAed: '200',
              discountedPriceAed: '180',
            },
          ],
        }).expect(200),
      );
      expect(body).toMatchObject({
        items: [
          { isHeavy: true, unitPriceEgp: '1500.00' },
          {
            isHeavy: false,
            originalPriceAed: '200.00',
            discountedPriceAed: '180.00',
            chargedPriceAed: '180.00',
            unitPriceEgp: '2970.00',
          },
        ],
      });
    });

    describe('when only Karen knows SHEIN’s prices', () => {
      /** A new request as the order form sends it: links and no prices. */
      const unpriced = async () => {
        const order = await orders.requested({ estimatedItemsEgp: null });
        await prisma.orderItem.updateMany({
          where: { orderId: order.id },
          data: { originalPriceAed: null, discountedPriceAed: null },
        });
        return order;
      };
      const DRESS_AED = { originalPriceAed: '100', discountedPriceAed: '50' };
      const BAG_AED = { originalPriceAed: '60', discountedPriceAed: '60' };

      it('shows no SHEIN price and suggests nothing', async () => {
        const { id } = await unpriced();
        const none = {
          originalPriceAed: null,
          discountedPriceAed: null,
          suggestedUnitPriceEgp: null,
        };
        expect(await bodyOf(send('get', String(id)).expect(200))).toMatchObject(
          { items: [none, none] },
        );
      });

      it('saves the prices she types while confirming', async () => {
        const order = await unpriced();
        const [dress, bag] = price(order).items;
        const body = await bodyOf(
          confirm(order.id, {
            items: [
              { ...dress, ...DRESS_AED },
              { ...bag, ...BAG_AED },
            ],
          }).expect(200),
        );
        expect(body).toMatchObject({
          price: { itemsTotalEgp: '2410.00', depositEgp: '723.00' },
          items: [
            { originalPriceAed: '100.00', unitPriceEgp: '1320.00' },
            { originalPriceAed: '60.00', unitPriceEgp: '990.00' },
          ],
        });
      });

      it('refuses to confirm until every item has one', async () => {
        const order = await unpriced();
        const [dress, bag] = price(order).items;
        const response = await confirm(order.id, {
          items: [{ ...dress, ...DRESS_AED }, bag],
        }).expect(400);
        expect(message(response)).toBe("Type SHEIN's price of every item.");
        expect(await history(order.id)).toHaveLength(1);
      });

      it('previews the items that have one, without a total', async () => {
        const order = await unpriced();
        const [dress, bag] = price(order).items;
        expect(
          await bodyOf(
            send('post', `${order.id}/preview-price`, {
              items: [
                { ...dress, ...DRESS_AED },
                { id: bag.id, isHeavy: false },
              ],
            }).expect(200),
          ),
        ).toEqual({
          aedToEgp: '16.5',
          items: [
            {
              id: dress.id,
              suggestedUnitPriceEgp: '1320.00',
              lineTotalEgp: '1320.00',
            },
            { id: bag.id, suggestedUnitPriceEgp: null, lineTotalEgp: null },
          ],
          itemsTotalEgp: null,
          depositEgp: null,
        });
      });

      it('needs none for an item that is out of stock', async () => {
        const order = await unpriced();
        const [dress, bag] = price(order).items;
        await send('post', `${order.id}/items/${bag.id}/remove`, {
          removedQuantity: 1,
          reason: 'out_of_stock',
        }).expect(200);
        const body = {
          items: [
            { ...dress, ...DRESS_AED },
            { id: bag.id, isHeavy: false },
          ],
        };
        const total = { itemsTotalEgp: '1320.00', depositEgp: '396.00' };
        expect(
          await bodyOf(
            send('post', `${order.id}/preview-price`, body).expect(200),
          ),
        ).toMatchObject(total);
        expect(await bodyOf(confirm(order.id, body).expect(200))).toMatchObject(
          { price: total },
        );
      });
    });

    const suggested = async (id: number) => {
      const { items } = (await bodyOf(send('get', String(id)).expect(200))) as {
        items: { suggestedUnitPriceEgp: string | null }[];
      };
      return items.map((item) => item.suggestedUnitPriceEgp);
    };

    it('suggests no price once the deposit is paid', async () => {
      const order = await orders.priced({ status: 'deposit_paid' });
      expect(await suggested(order.id)).toEqual([null, null]);
    });

    it('keeps the saved rate, but prices an expired quote at today’s', async () => {
      const open = await orders.priced();
      const expired = await orders.priced({
        quoteExpiresAt: new Date(Date.now() - 1000),
      });
      await prisma.exchangeRate.create({
        data: { aedToEgp: '20', setById: adminId },
      });
      // What Karen is shown is what confirming then saves.
      expect(await suggested(open.id)).toEqual(['1320.00', '990.00']);
      expect(await suggested(expired.id)).toEqual(['1600.00', '1200.00']);
      const first = await confirm(open.id, price(open)).expect(200);
      expect(first.body).toMatchObject({
        aedToEgp: '16.5',
        items: [{ unitPriceEgp: '1320.00' }, {}],
      });
      const again = await confirm(expired.id, price(expired)).expect(200);
      expect(again.body).toMatchObject({
        aedToEgp: '20',
        quoteExpired: false,
        items: [{ unitPriceEgp: '1600.00' }, {}],
      });
    });

    it('charges nothing for pieces already taken off', async () => {
      const order = await orders.requested();
      const [, bag] = order.items;
      await send('post', `${order.id}/items/${bag.id}/remove`, {
        removedQuantity: 1,
        reason: 'out_of_stock',
      }).expect(200);
      const body = await bodyOf(confirm(order.id, price(order)).expect(200));
      expect(body).toMatchObject({
        price: { itemsTotalEgp: '1320.00', depositEgp: '396.00' },
      });
    });

    it('refuses once money was sent, and changes nothing', async () => {
      const order = await orders.priced();
      const sent = await prisma.payment.create({
        data: payment(order.id, { status: 'pending', confirmedEgp: null }),
      });
      await confirm(order.id, price(order)).expect(409);
      await prisma.payment.update({
        where: { id: sent.id },
        data: { status: 'confirmed', confirmedEgp: '700' },
      });
      await confirm(order.id, price(order)).expect(409);
      await prisma.payment.update({
        where: { id: sent.id },
        data: { status: 'rejected', confirmedEgp: null },
      });
      await confirm(order.id, price(order)).expect(200);
    });

    it.each(['deposit_paid', 'delivered', 'cancelled'] as const)(
      'refuses a %s order',
      async (status) => {
        const order = await orders.priced({ status });
        await confirm(order.id, price(order)).expect(409);
      },
    );

    it('needs every item of the order, once', async () => {
      const order = await orders.requested();
      const other = await orders.requested();
      const { items } = price(order);
      for (const wrong of [
        [items[0]],
        [items[0], items[0]],
        [...items, items[1]],
        [...items, price(other).items[1]],
      ]) {
        await confirm(order.id, { items: wrong }).expect(400);
      }
      expect(await history(order.id)).toHaveLength(1);
    });

    it.each([
      ['a heavy item without a price', { isHeavy: true }],
      ['a typed price on an item that is not heavy', { unitPriceEgp: '10' }],
      ['a surcharge on an item that is not heavy', { heavySurchargeEgp: '1' }],
      ['only one of the two SHEIN prices', { discountedPriceAed: '10' }],
      ['a price of nothing', { isHeavy: true, unitPriceEgp: '0' }],
      ['a price that is not whole', { isHeavy: true, unitPriceEgp: '9.5' }],
      ['a number instead of text', { isHeavy: true, unitPriceEgp: 990 }],
      [
        'a discounted price above the original',
        { originalPriceAed: '10', discountedPriceAed: '11' },
      ],
      ['an unknown field', { lineTotalEgp: '1' }],
    ])('refuses %s', async (_name, change) => {
      const order = await orders.requested();
      const body = price(order);
      const first = { ...body.items[0], ...change };
      await confirm(order.id, {
        ...body,
        items: [first, body.items[1]],
      }).expect(400);
    });

    it.each([
      ['a delivery fee, which comes later', { deliveryFeeEgp: '70' }],
      ['a discount limit above 100', { discountLimitPercent: '101' }],
      ['an empty discount limit', { discountLimitPercent: null }],
    ])('refuses %s', async (_name, change) => {
      const order = await orders.requested();
      await confirm(order.id, { ...price(order), ...change }).expect(400);
    });

    it('says when there is no such order', async () => {
      const order = await orders.requested();
      await confirm(999999, price(order)).expect(404);
    });
  });

  describe('PATCH /admin/orders/:id', () => {
    it('corrects contact details and the batch', async () => {
      const order = await orders.priced();
      const body = await bodyOf(
        send('patch', `${order.id}`, {
          contactName: ' New Name ',
          contactPhone: '011 1234 5678',
          address: '2 Test Street',
          batchId,
        }).expect(200),
      );
      expect(body).toMatchObject({
        contactName: 'New Name',
        contactPhone: '+201112345678',
        address: '2 Test Street',
        batch: { id: batchId },
        status: 'quoted',
      });
      const second = await send('patch', `${order.id}`, { batchId: null });
      expect(second.body).toMatchObject({
        batch: null,
        contactName: 'New Name',
      });
    });

    /** Priced and arrived, with delivery or pickup still to choose. */
    const arrived = (city: 'alexandria' | 'cairo') =>
      orders.priced({
        status: 'arrived',
        city,
        deliveryMethod: null,
        address: null,
        deliveryFeeEgp: null,
        totalEgp: '2410',
      });
    const courier = { deliveryMethod: 'courier', address: 'Street' };
    const patch = (id: number, change: object) =>
      send('patch', `${id}`, change);

    it('sets a fee for Cairo, and then delivery with it', async () => {
      const { id } = await arrived('cairo');
      const early = await patch(id, courier).expect(409);
      expect(message(early)).toMatch(/fee is not set/);
      expect((await patch(id, { courierFeeEgp: '190' })).body).toMatchObject({
        courierFeeEgp: '190.00',
        price: { deliveryFeeEgp: null, totalEgp: '2410.00' },
      });
      expect((await patch(id, courier)).body).toMatchObject({
        ...courier,
        price: { deliveryFeeEgp: '190.00', totalEgp: '2600.00' },
      });
      // Corrected after the choice, the fee changes the total too.
      expect((await patch(id, { courierFeeEgp: '140' })).body).toMatchObject({
        price: { deliveryFeeEgp: '140.00', totalEgp: '2550.00' },
      });
    });

    it('clears the choice and the fee when the city changes', async () => {
      const { id } = await arrived('cairo');
      await patch(id, { ...courier, courierFeeEgp: '190' }).expect(200);
      expect((await patch(id, { city: 'alexandria' })).body).toMatchObject({
        city: 'alexandria',
        deliveryMethod: null,
        address: null,
        courierFeeEgp: null,
        price: { deliveryFeeEgp: null, totalEgp: '2410.00' },
      });
    });

    it('keeps an address exactly when a courier needs one', async () => {
      const { id } = await arrived('alexandria');
      await patch(id, { deliveryMethod: 'courier' }).expect(400);
      await patch(id, { address: 'Street' }).expect(400);
      await patch(id, courier).expect(200);
      expect(
        (await patch(id, { deliveryMethod: 'pickup' })).body,
      ).toMatchObject({ address: null, price: { deliveryFeeEgp: '0.00' } });
    });

    it('chooses nothing before the order has arrived', async () => {
      const { id } = await orders.requested();
      await patch(id, { deliveryMethod: 'pickup' }).expect(409);
      await patch(id, { city: 'cairo' }).expect(200);
    });

    it('settles the delivery once the order goes out', async () => {
      const { id } = await orders.priced({ status: 'out_for_delivery' });
      await patch(id, { deliveryMethod: 'pickup' }).expect(409);
      await patch(id, { city: 'cairo' }).expect(409);
      await patch(id, { courierFeeEgp: '1' }).expect(409);
      // A better address changes no money.
      expect((await patch(id, { address: 'New' })).body).toMatchObject({
        address: 'New',
        price: { totalEgp: '2480.00' },
      });
    });

    it('keeps the batch once SHEIN has the order', async () => {
      const order = await orders.priced({ status: 'ordered', batchId });
      await send('patch', `${order.id}`, { batchId: null }).expect(409);
      await send('patch', `${order.id}`, { batchId }).expect(200);
    });

    it('refuses a batch that is missing or no longer open', async () => {
      const order = await orders.priced();
      const closed = await prisma.batch.create({
        data: { name: 'Old', orderDate: new Date(), status: 'ordered' },
      });
      await send('patch', `${order.id}`, { batchId: 999999 }).expect(404);
      await send('patch', `${order.id}`, { batchId: closed.id }).expect(409);
    });

    it.each([
      { contactName: null },
      { contactName: ' ' },
      { contactPhone: '123' },
      { address: null },
      { city: 'giza' },
      { courierFeeEgp: '-1' },
      { courierFeeEgp: '140.50' },
      { batchId: 'January' },
      { status: 'delivered' },
    ])('refuses %j', async (body) => {
      const order = await orders.requested();
      await send('patch', `${order.id}`, body).expect(400);
    });
  });

  describe('POST /admin/orders/:id/status', () => {
    const move = (id: number, status: string, note?: string) =>
      send('post', `${id}/status`, { status, note });

    it('takes a paid order to its delivery, and records each move', async () => {
      const order = await orders.priced({ status: 'deposit_paid', batchId });
      await prisma.payment.create({ data: payment(order.id) });
      await move(order.id, 'ordered', 'SHEIN order 123').expect(200);
      await move(order.id, 'arrived').expect(200);
      await move(order.id, 'out_for_delivery').expect(200);

      const unpaid = await move(order.id, 'delivered').expect(409);
      expect(message(unpaid)).toMatch(/balance/);
      await prisma.payment.create({
        data: payment(order.id, { type: 'balance', confirmedEgp: '1757' }),
      });
      const body = await bodyOf(move(order.id, 'delivered').expect(200));
      expect(body).toMatchObject({
        status: 'delivered',
        deliveredAt: expect.any(String) as string,
        balanceEgp: '0.00',
      });

      expect(await history(order.id)).toMatchObject([
        { toStatus: 'requested' },
        {
          fromStatus: 'deposit_paid',
          toStatus: 'ordered',
          changedById: adminId,
          note: 'SHEIN order 123',
        },
        { fromStatus: 'ordered', toStatus: 'arrived', note: null },
        { fromStatus: 'arrived', toStatus: 'out_for_delivery' },
        { fromStatus: 'out_for_delivery', toStatus: 'delivered' },
      ]);
    });

    it('refuses to skip ahead, and records nothing', async () => {
      const order = await orders.requested();
      await move(order.id, 'delivered').expect(409);
      expect(await history(order.id)).toHaveLength(1);
    });

    it('cancels a request that was never paid', async () => {
      const order = await orders.requested();
      const body = await bodyOf(
        move(order.id, 'cancelled', 'Changed her mind'),
      );
      expect(body).toMatchObject({ status: 'cancelled' });
    });

    it('cancels a paid order when all is out of stock, and owes the money', async () => {
      const order = await orders.priced({ status: 'deposit_paid', batchId });
      await prisma.payment.create({ data: payment(order.id) });
      await move(order.id, 'cancelled').expect(409);
      for (const { id } of order.items) {
        await send('post', `${order.id}/items/${id}/remove`, {
          removedQuantity: 1,
          reason: 'out_of_stock',
        }).expect(200);
      }
      const body = await bodyOf(move(order.id, 'cancelled').expect(200));
      expect(body).toMatchObject({
        status: 'cancelled',
        balanceEgp: '-723.00',
      });
    });

    it('moves once when two clicks arrive together', async () => {
      const order = await orders.priced({ status: 'ordered', batchId });
      const answers = await Promise.all(
        [1, 2, 3, 4].map(() => move(order.id, 'arrived')),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([
        200, 409, 409, 409,
      ]);
      expect(await history(order.id)).toHaveLength(2);
    });

    it.each([{}, { status: 'paid' }, { status: 'arrived', note: ' ' }])(
      'refuses %j',
      async (body) => {
        const order = await orders.requested();
        await send('post', `${order.id}/status`, body).expect(400);
      },
    );
  });

  describe('POST /admin/orders/:id/items/:itemId/remove', () => {
    const remove = (
      order: { id: number },
      itemId: number,
      removedQuantity = 1,
      reason = 'out_of_stock',
    ) =>
      send('post', `${order.id}/items/${itemId}/remove`, {
        removedQuantity,
        reason,
      });

    it('takes the bag off, and keeps the deposit that was paid', async () => {
      const order = await orders.priced({ status: 'deposit_paid' });
      await prisma.payment.create({ data: payment(order.id) });
      const body = await bodyOf(remove(order, order.items[1].id).expect(200));
      expect(body).toMatchObject({
        price: {
          itemsTotalEgp: '1320.00',
          totalEgp: '1390.00',
          depositEgp: '723.00',
        },
        balanceEgp: '667.00',
        items: [
          { removedQuantity: 0, removedReason: null },
          {
            removedQuantity: 1,
            removedReason: 'out_of_stock',
            lineTotalEgp: '0.00',
          },
        ],
      });
    });

    it('lowers a deposit that is not paid yet', async () => {
      const order = await orders.priced();
      const body = await bodyOf(remove(order, order.items[1].id).expect(200));
      expect(body).toMatchObject({
        status: 'quoted',
        price: { depositEgp: '396.00' },
      });
    });

    it('counts the deposit as paid if what was sent now covers it', async () => {
      const order = await orders.priced();
      await prisma.payment.create({
        data: payment(order.id, { confirmedEgp: '700' }),
      });
      const body = await bodyOf(remove(order, order.items[1].id).expect(200));
      expect(body).toMatchObject({ status: 'deposit_paid' });
      expect(await history(order.id)).toMatchObject([
        {},
        { fromStatus: 'quoted', toStatus: 'deposit_paid' },
      ]);
    });

    it('takes a piece off once, however often the request is sent', async () => {
      const order = await orders.priced({ status: 'deposit_paid' });
      const [dress] = order.items;
      await prisma.orderItem.update({
        where: { id: dress.id },
        data: { quantity: 3, lineTotalEgp: '3960' },
      });
      const answers = await Promise.all(
        [1, 2, 3].map(() => remove(order, dress.id, 1)),
      );
      expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
      const body = await bodyOf(remove(order, dress.id, 2).expect(200));
      expect(body).toMatchObject({
        items: [{ removedQuantity: 2, lineTotalEgp: '1320.00' }, {}],
      });
      await remove(order, dress.id, 1).expect(409);
      await remove(order, dress.id, 4).expect(400);
    });

    it('waits until a payment is checked', async () => {
      const order = await orders.priced();
      await prisma.payment.create({
        data: payment(order.id, { status: 'pending', confirmedEgp: null }),
      });
      await remove(order, order.items[0].id).expect(409);
    });

    it.each<[OrderStatus, string, number]>([
      ['ordered', 'out_of_stock', 200],
      ['ordered', 'damaged', 409],
      ['arrived', 'wrong', 200],
      ['delivered', 'damaged', 200],
      ['delivered', 'out_of_stock', 409],
      ['cancelled', 'out_of_stock', 409],
    ])('on a %s order, %s gives %i', async (status, reason, expected) => {
      const order = await orders.priced({ status });
      await remove(order, order.items[0].id, 1, reason).expect(expected);
    });

    it('finds only items of that order', async () => {
      const order = await orders.priced();
      const other = await orders.priced();
      await remove(order, other.items[0].id).expect(404);
      await remove(order, order.items[0].id, 0).expect(400);
      await remove(order, order.items[0].id, 1, 'lost').expect(400);
    });
  });
});
