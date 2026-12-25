import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { BAG, DRESS, orderMaker, SETTINGS } from './test-orders';

interface Profit {
  sheinOrders: { id: number; items: { id: number }[] }[];
  weightCharges: { id: number; amountEgp: string }[];
  itemsWithoutSheinOrder: { id: number }[];
  profitEgp: string;
  isFinal: boolean;
}

describe('Batch costs and profit (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let token: string;
  let orders: ReturnType<typeof orderMaker>;
  let batchId: number;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('batch_costs'));
    const adminId = await createAdmin(prisma);
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    orders = orderMaker(prisma, () => rate.id);
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    ({ id: batchId } = await createBatch());
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const createBatch = () =>
    prisma.batch.create({
      data: { name: 'January', orderDate: new Date('2027-01-10') },
    });
  const send = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body = {},
    batch = batchId,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/batches/${batch}${path}`)
      .set('Authorization', token)
      .send(body);
  /** Sends a request that must work, and returns the batch's profit. */
  const change = async (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body = {},
  ) => {
    const response = await send(method, path, body);
    expect([200, 201]).toContain(response.status);
    return response.body as Profit;
  };
  const profit = () => change('get', '/profit');
  const newSheinOrder = async (body = {}) =>
    (await change('post', '/shein-orders', body)).sheinOrders.at(-1)!.id;
  const paidOrder = () => orders.priced({ batchId, status: 'deposit_paid' });

  it('goes from an empty batch to a final profit', async () => {
    const order = await paidOrder();
    const [dress, bag] = order.items;
    const line = (item: typeof DRESS | typeof BAG, id: number) => ({
      id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      description: null,
      sheinUrl: item.sheinUrl,
      cartUrl: null,
      size: 'size' in item ? item.size : null,
      color: 'color' in item ? item.color : null,
      quantity: 1,
      removedQuantity: 0,
      removedReason: null,
      paidAed: null,
    });
    const dressLine = { ...line(DRESS, dress.id), toldEgp: '1320.00' };
    const bagLine = { ...line(BAG, bag.id), toldEgp: '1090.00' };
    expect(await profit()).toEqual({
      batch: { id: batchId, name: 'January' },
      sheinOrders: [],
      itemsWithoutSheinOrder: [dressLine, bagLine],
      weightCharges: [],
      toldEgp: '2410.00',
      paidEgp: '0.00',
      weightEgp: '0.00',
      profitEgp: '2410.00',
      isFinal: false,
      missing: { itemsWithoutSheinOrder: 2, paidPrices: 0, rates: 0 },
    });

    const first = await newSheinOrder({ reference: ' GSH123 ' });
    const second = await newSheinOrder({ aedToEgp: '14.5' });
    await change('post', `/shein-orders/${first}/items`, {
      items: [{ id: dress.id }],
    });
    await change('post', `/shein-orders/${second}/items`, {
      items: [{ id: bag.id, paidAed: '55.50' }],
    });
    await change('post', `/shein-orders/${first}/items`, {
      items: [{ id: dress.id, paidAed: '48' }],
    });
    await change('patch', `/shein-orders/${first}`, { aedToEgp: '14' });
    await change('post', '/weight-charges', { amountEgp: '300' });
    await change('post', '/weight-charges', { amountEgp: '120.50', note: 'B' });

    expect(await profit()).toEqual({
      batch: { id: batchId, name: 'January' },
      sheinOrders: [
        {
          id: first,
          reference: 'GSH123',
          aedToEgp: '14',
          items: [{ ...dressLine, paidAed: '48.00' }],
          toldEgp: '1320.00',
          paidAed: '48.00',
          paidEgp: '672.00',
        },
        {
          id: second,
          reference: null,
          aedToEgp: '14.5',
          items: [{ ...bagLine, paidAed: '55.50' }],
          toldEgp: '1090.00',
          paidAed: '55.50',
          paidEgp: '804.75',
        },
      ],
      itemsWithoutSheinOrder: [],
      weightCharges: [
        {
          id: expect.any(Number) as number,
          amountEgp: '300.00',
          note: null,
          createdAt: expect.any(String) as string,
        },
        {
          id: expect.any(Number) as number,
          amountEgp: '120.50',
          note: 'B',
          createdAt: expect.any(String) as string,
        },
      ],
      toldEgp: '2410.00',
      paidEgp: '1476.75',
      weightEgp: '420.50',
      profitEgp: '512.75',
      isFinal: true,
      missing: { itemsWithoutSheinOrder: 0, paidPrices: 0, rates: 0 },
    });
  });

  it('shows customers none of it', async () => {
    const order = await paidOrder();
    const id = await newSheinOrder({
      aedToEgp: '14.3217',
      reference: 'SECRET',
    });
    await change('post', `/shein-orders/${id}/items`, {
      items: [{ id: order.items[0].id, paidAed: '47.11' }],
    });
    await change('post', '/weight-charges', { amountEgp: '313.13' });
    const tracked = await request(app.getHttpServer())
      .post('/api/v1/orders/track')
      .send({ orderNumber: order.orderNumber, phone: '01012345678' })
      .expect(200);
    const text = JSON.stringify(tracked.body);
    expect(text).toContain(order.orderNumber);
    expect(text).not.toMatch(
      /14\.32|SECRET|47\.11|313\.13|paidAed|profit|weight|sheinOrder|batch/i,
    );
    await request(app.getHttpServer())
      .get(`/api/v1/admin/batches/${batchId}/profit`)
      .expect(401);
  });

  describe('which items count', () => {
    it('leaves out orders without a paid deposit and cancelled ones', async () => {
      await orders.priced({ batchId });
      await orders.requested({ batchId });
      await orders.priced({ batchId, status: 'cancelled' });
      expect(await profit()).toMatchObject({
        itemsWithoutSheinOrder: [],
        toldEgp: '0.00',
        isFinal: false,
      });
    });

    it('does not count pieces that were taken off as sales', async () => {
      const order = await paidOrder();
      const [dress, bag] = order.items;
      await request(app.getHttpServer())
        .post(`/api/v1/admin/orders/${order.id}/items/${bag.id}/remove`)
        .set('Authorization', token)
        .send({ removedQuantity: 1, reason: 'out_of_stock' })
        .expect(200);
      expect(await profit()).toMatchObject({
        itemsWithoutSheinOrder: [{ id: dress.id }],
        toldEgp: '1320.00',
      });
    });

    it('keeps the cost, but no sale, of a bought item that was cancelled', async () => {
      const order = await paidOrder();
      const id = await newSheinOrder({ aedToEgp: '14' });
      await change('post', `/shein-orders/${id}/items`, {
        items: order.items.map((item) => ({ id: item.id, paidAed: '10' })),
      });
      await prisma.order.update({
        where: { id: order.id },
        data: { status: 'cancelled' },
      });
      expect(await profit()).toMatchObject({
        toldEgp: '0.00',
        profitEgp: '-280.00',
      });
      // SHEIN gave the money back, so the price can still be corrected.
      const refunded = await change('post', `/shein-orders/${id}/items`, {
        items: order.items.map((item) => ({ id: item.id, paidAed: '0' })),
      });
      expect(refunded.profitEgp).toBe('0.00');
    });
  });

  describe('SHEIN orders', () => {
    it('moves an item to another one and keeps its paid price', async () => {
      const [item] = (await paidOrder()).items;
      const [a, b] = [await newSheinOrder(), await newSheinOrder()];
      await change('post', `/shein-orders/${a}/items`, {
        items: [{ id: item.id, paidAed: '48' }],
      });
      const moved = await change('post', `/shein-orders/${b}/items`, {
        items: [{ id: item.id }],
      });
      expect(moved.sheinOrders).toMatchObject([
        { id: a, items: [] },
        { id: b, items: [{ id: item.id, paidAed: '48.00' }] },
      ]);
    });

    it('empties a paid price or a rate with null', async () => {
      const [item] = (await paidOrder()).items;
      const id = await newSheinOrder({ aedToEgp: '14', reference: 'X' });
      await change('post', `/shein-orders/${id}/items`, {
        items: [{ id: item.id, paidAed: '48' }],
      });
      await change('post', `/shein-orders/${id}/items`, {
        items: [{ id: item.id, paidAed: null }],
      });
      const body = await change('patch', `/shein-orders/${id}`, {
        aedToEgp: null,
      });
      expect(body.sheinOrders).toMatchObject([
        { reference: 'X', aedToEgp: null, items: [{ paidAed: null }] },
      ]);
    });

    it('takes an item out, which also empties its paid price', async () => {
      const [item] = (await paidOrder()).items;
      const id = await newSheinOrder();
      await change('post', `/shein-orders/${id}/items`, {
        items: [{ id: item.id, paidAed: '48' }],
      });
      await send('delete', `/shein-orders/${id}`).expect(409);
      const body = await change(
        'delete',
        `/shein-orders/${id}/items/${item.id}`,
      );
      expect(body.itemsWithoutSheinOrder).toContainEqual(
        expect.objectContaining({ id: item.id, paidAed: null }),
      );
      await send('delete', `/shein-orders/${id}/items/${item.id}`).expect(404);
      expect(
        (await change('delete', `/shein-orders/${id}`)).sheinOrders,
      ).toEqual([]);
    });

    it('takes all the items sent or none', async () => {
      const good = (await paidOrder()).items[0].id;
      const unpaid = (await orders.priced({ batchId })).items[0].id;
      const elsewhere = (await orders.priced({ status: 'deposit_paid' }))
        .items[0].id;
      const id = await newSheinOrder();
      const add = (...ids: number[]) =>
        send('post', `/shein-orders/${id}/items`, {
          items: ids.map((id) => ({ id })),
        });
      await add(good, unpaid).expect(409);
      await add(good, elsewhere).expect(409);
      await add(good, 999999).expect(404);
      await add(good, good).expect(400);
      expect((await profit()).sheinOrders).toMatchObject([{ items: [] }]);
    });

    it('keeps an order in the batch while SHEIN orders hold its items', async () => {
      const order = await paidOrder();
      const id = await newSheinOrder();
      const path = `/shein-orders/${id}/items`;
      await change('post', path, { items: [{ id: order.items[0].id }] });
      const other = await createBatch();
      const move = () =>
        send('post', '/orders', { orderIds: [order.id] }, other.id);
      const refused = await bodyOf(move().expect(409));
      expect((refused as { message: string }).message).toContain(
        order.orderNumber,
      );
      // The batch it is already in changes nothing, so it is fine.
      await send('post', '/orders', { orderIds: [order.id] }).expect(200);
      await change('delete', `${path}/${order.items[0].id}`);
      await move().expect(200);
    });

    it('never leaves an item in a batch its order has left', async () => {
      const order = await paidOrder();
      const id = await newSheinOrder();
      const other = await createBatch();
      const answers = await Promise.all([
        send('post', `/shein-orders/${id}/items`, {
          items: [{ id: order.items[0].id }],
        }),
        send('post', '/orders', { orderIds: [order.id] }, other.id),
      ]);
      const statuses = answers.map(({ status }) => status).sort();
      expect(statuses).toEqual([200, 409]);
    });
  });

  it('corrects and deletes a weight charge', async () => {
    const add = (amountEgp: string) =>
      change('post', '/weight-charges', { amountEgp });
    await add('300');
    const [wrong, twice] = (await add('300')).weightCharges;
    const path = `/weight-charges/${wrong.id}`;
    const edited = await change('patch', path, { amountEgp: '30', note: 'x' });
    expect(edited).toMatchObject({
      weightEgp: '330.00',
      weightCharges: [{ amountEgp: '30.00', note: 'x' }, { note: null }],
    });
    expect(await change('delete', `/weight-charges/${twice.id}`)).toMatchObject(
      { weightEgp: '30.00' },
    );
  });

  it('finds only what is in the batch', async () => {
    const id = await newSheinOrder();
    const [{ id: chargeId }] = (
      await change('post', '/weight-charges', { amountEgp: '1' })
    ).weightCharges;
    const other = (await createBatch()).id;
    const charge = { amountEgp: '2' };
    for (const batch of [other, 999999]) {
      await send('patch', `/shein-orders/${id}`, {}, batch).expect(404);
      await send('delete', `/shein-orders/${id}`, {}, batch).expect(404);
      await send(
        'post',
        `/shein-orders/${id}/items`,
        { items: [{ id: 1 }] },
        batch,
      ).expect(404);
      const path = `/weight-charges/${chargeId}`;
      await send('patch', path, charge, batch).expect(404);
      await send('delete', path, {}, batch).expect(404);
    }
    await send('get', '/profit', {}, 999999).expect(404);
    await send('post', '/shein-orders', {}, 999999).expect(404);
    await send('post', '/weight-charges', charge, 999999).expect(404);
  });

  it.each([
    ['/shein-orders', { aedToEgp: '0' }],
    ['/shein-orders', { aedToEgp: '145' }],
    ['/shein-orders', { aedToEgp: 14 }],
    ['/shein-orders', { reference: '' }],
    ['/weight-charges', {}],
    ['/weight-charges', { amountEgp: '0' }],
    ['/weight-charges', { amountEgp: '-5' }],
    ['/weight-charges', { amountEgp: '1.234' }],
    ['/shein-orders/1/items', {}],
    ['/shein-orders/1/items', { items: [] }],
    ['/shein-orders/1/items', { items: [{ paidAed: '1' }] }],
    ['/shein-orders/1/items', { items: [{ id: 1, paidAed: '-1' }] }],
    ['/shein-orders/1/items', { items: ['x'] }],
  ])('POST %s refuses %j', async (path, body) => {
    await send('post', path, body).expect(400);
  });
});
