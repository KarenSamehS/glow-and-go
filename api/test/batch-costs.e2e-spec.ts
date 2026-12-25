import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { BAG, DRESS, orderMaker, SETTINGS } from './test-orders';

interface Profit {
  aedToEgp: string | null;
  items: { id: number; paidAed: string | null }[];
  weightCharges: { id: number; amountEgp: string }[];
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
      paidEgp: null,
    });
    const dressLine = { ...line(DRESS, dress.id), toldEgp: '1320.00' };
    const bagLine = { ...line(BAG, bag.id), toldEgp: '1090.00' };
    expect(await profit()).toEqual({
      batch: { id: batchId, name: 'January' },
      aedToEgp: null,
      items: [dressLine, bagLine],
      weightCharges: [],
      toldEgp: '2410.00',
      paidAed: '0.00',
      paidEgp: null,
      weightEgp: '0.00',
      profitEgp: '2410.00',
      isFinal: false,
      missing: { paidPrices: 2, rate: true },
    });

    await change('patch', '/costs', {
      aedToEgp: '14.5',
      items: [{ id: bag.id, paidAed: '55.50' }],
    });
    await change('patch', '/costs', {
      items: [{ id: dress.id, paidAed: '48' }],
    });
    await change('patch', '/costs', { aedToEgp: '14.25' });
    await change('post', '/weight-charges', { amountEgp: '300' });
    await change('post', '/weight-charges', { amountEgp: '120.50', note: 'B' });

    expect(await profit()).toEqual({
      batch: { id: batchId, name: 'January' },
      aedToEgp: '14.25',
      items: [
        { ...dressLine, paidAed: '48.00', paidEgp: '684.00' },
        { ...bagLine, paidAed: '55.50', paidEgp: '790.88' },
      ],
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
      paidAed: '103.50',
      paidEgp: '1474.88',
      weightEgp: '420.50',
      profitEgp: '514.62',
      isFinal: true,
      missing: { paidPrices: 0, rate: false },
    });
  });

  it('shows customers none of it', async () => {
    const order = await paidOrder();
    await change('patch', '', { notes: 'SECRET' });
    await change('patch', '/costs', {
      aedToEgp: '14.3217',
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
      /14\.32|SECRET|47\.11|313\.13|paidAed|profit|weight|notes|batch/i,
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
        items: [],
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
        items: [{ id: dress.id }],
        toldEgp: '1320.00',
      });
    });

    it('keeps the cost, but no sale, of a bought item that was cancelled', async () => {
      const order = await paidOrder();
      await change('patch', '/costs', {
        aedToEgp: '14',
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
      const refunded = await change('patch', '/costs', {
        items: order.items.map((item) => ({ id: item.id, paidAed: '0' })),
      });
      expect(refunded.profitEgp).toBe('0.00');
    });
  });

  describe('the rate and the paid prices', () => {
    const costs = (...items: unknown[]) => send('patch', '/costs', { items });

    it('empties them with null, and keeps what is left out', async () => {
      const [dress, bag] = (await paidOrder()).items;
      await change('patch', '/costs', {
        aedToEgp: '14',
        items: [
          { id: dress.id, paidAed: '48' },
          { id: bag.id, paidAed: '50' },
        ],
      });
      expect(
        await change('patch', '/costs', {
          items: [{ id: dress.id, paidAed: null }],
        }),
      ).toMatchObject({
        aedToEgp: '14',
        items: [{ paidAed: null }, { paidAed: '50.00' }],
      });
      expect(await change('patch', '/costs', { aedToEgp: null })).toMatchObject(
        { aedToEgp: null, items: [{ paidAed: null }, { paidAed: '50.00' }] },
      );
    });

    it('saves all that was sent or nothing', async () => {
      const good = (await paidOrder()).items[0].id;
      const unpaid = (await orders.priced({ batchId })).items[0].id;
      const elsewhere = (await orders.priced({ status: 'deposit_paid' }))
        .items[0].id;
      const save = (...ids: number[]) =>
        send('patch', '/costs', {
          aedToEgp: '14',
          items: ids.map((id) => ({ id, paidAed: '5' })),
        });
      await save(good, unpaid).expect(409);
      await save(good, elsewhere).expect(409);
      await save(good, 999999).expect(404);
      await save(good, good).expect(400);
      const body = await profit();
      expect(body.aedToEgp).toBeNull();
      expect(body.items.map(({ paidAed }) => paidAed)).toEqual([null, null]);
    });

    it('keeps an order in the batch while its items have paid prices', async () => {
      const order = await paidOrder();
      const id = order.items[0].id;
      await costs({ id, paidAed: '48' }).expect(200);
      const other = await createBatch();
      const move = () =>
        send('post', '/orders', { orderIds: [order.id] }, other.id);
      const refused = await bodyOf(move().expect(409));
      expect((refused as { message: string }).message).toContain(
        order.orderNumber,
      );
      // The batch it is already in changes nothing, so it is fine.
      await send('post', '/orders', { orderIds: [order.id] }).expect(200);
      await costs({ id, paidAed: null }).expect(200);
      await move().expect(200);
    });

    it('never saves a price in a batch the order has left', async () => {
      const order = await paidOrder();
      const other = await createBatch();
      const answers = await Promise.all([
        costs({ id: order.items[0].id, paidAed: '48' }),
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
    const { id } = (await paidOrder()).items[0];
    const [{ id: chargeId }] = (
      await change('post', '/weight-charges', { amountEgp: '1' })
    ).weightCharges;
    const other = (await createBatch()).id;
    const charge = { amountEgp: '2' };
    for (const batch of [other, 999999]) {
      await send(
        'patch',
        '/costs',
        { items: [{ id, paidAed: '1' }] },
        batch,
      ).expect(batch === other ? 409 : 404);
      const path = `/weight-charges/${chargeId}`;
      await send('patch', path, charge, batch).expect(404);
      await send('delete', path, {}, batch).expect(404);
    }
    await send('get', '/profit', {}, 999999).expect(404);
    await send('patch', '/costs', { aedToEgp: '14' }, 999999).expect(404);
    await send('post', '/weight-charges', charge, 999999).expect(404);
  });

  it.each([
    ['post', '/weight-charges', {}],
    ['post', '/weight-charges', { amountEgp: '0' }],
    ['post', '/weight-charges', { amountEgp: '-5' }],
    ['post', '/weight-charges', { amountEgp: '1.234' }],
    ['patch', '/costs', { aedToEgp: '0' }],
    ['patch', '/costs', { aedToEgp: '145' }],
    ['patch', '/costs', { aedToEgp: 14 }],
    ['patch', '/costs', { items: null }],
    ['patch', '/costs', { items: [{ id: 1 }] }],
    ['patch', '/costs', { items: [{ paidAed: '1' }] }],
    ['patch', '/costs', { items: [{ id: 1, paidAed: '-1' }] }],
    ['patch', '/costs', { items: ['x'] }],
  ] as const)('%s %s refuses %j', async (method, path, body) => {
    await send(method, path, body).expect(400);
  });
});
