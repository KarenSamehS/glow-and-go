import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { BAG, DRESS, orderMaker } from './test-orders';

describe('Batches (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let rateId: number;
  let token: string;
  let orders: ReturnType<typeof orderMaker>;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('batches'));
    const adminId = await createAdmin(prisma);
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
    orders = orderMaker(prisma, () => rateId);
    app = await startTestApp(url);
    token = await logIn(app);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const send = (method: 'get' | 'post' | 'patch', path = '', body = {}) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/batches${path}`)
      .set('Authorization', token)
      .send(body);
  const JANUARY = { name: 'January', orderDate: '2027-01-10' };
  async function createBatch(body: object = JANUARY): Promise<number> {
    const response = await send('post', '', body).expect(201);
    return (response.body as { id: number }).id;
  }
  const batchOf = async (id: number) =>
    (await prisma.order.findUniqueOrThrow({ where: { id } })).batchId;

  it('creates, edits and lists batches, latest ordering date first', async () => {
    const body = await bodyOf(send('post', '', JANUARY).expect(201));
    expect(body).toEqual({
      id: expect.any(Number) as number,
      ...JANUARY,
      status: 'open',
      notes: null,
      orderCount: 0,
    });
    const { id } = body as { id: number };
    const february = await createBatch({
      name: ' February ',
      orderDate: '2027-02-10',
      notes: 'Before Valentine’s',
    });
    await orders.priced({ batchId: id });

    const edited = await send('patch', `/${id}`, { status: 'ordered' });
    expect(edited.body).toMatchObject({ ...JANUARY, status: 'ordered' });
    await send('patch', `/${february}`, { notes: null }).expect(200);

    expect((await send('get').expect(200)).body).toEqual([
      {
        id: february,
        name: 'February',
        orderDate: '2027-02-10',
        status: 'open',
        notes: null,
        orderCount: 0,
      },
      { id, ...JANUARY, status: 'ordered', notes: null, orderCount: 1 },
    ]);
  });

  it.each([
    {},
    { name: 'January' },
    { ...JANUARY, name: '' },
    { ...JANUARY, orderDate: '10/01/2027' },
    { ...JANUARY, orderDate: '2027-02-30' },
    { ...JANUARY, orderDate: '2027-01-10T10:00:00Z' },
    { ...JANUARY, status: 'open' },
  ])('does not create %j', async (body) => {
    await send('post', '', body).expect(400);
  });

  it.each([{ name: null }, { orderDate: null }, { status: 'lost' }])(
    'does not edit to %j',
    async (body) => {
      const id = await createBatch();
      await send('patch', `/${id}`, body).expect(400);
    },
  );

  it('says when there is no such batch', async () => {
    await send('patch', '/999999', { name: 'x' }).expect(404);
    await send('get', '/999999/shopping-list').expect(404);
    await send('post', '/999999/orders', { orderIds: [1] }).expect(404);
  });

  describe('POST /admin/batches/:id/orders', () => {
    it('puts orders in the batch, also from another one', async () => {
      const [first, second] = [await createBatch(), await createBatch()];
      const a = await orders.priced({ batchId: first });
      const b = await orders.requested();
      const body = await bodyOf(
        send('post', `/${second}/orders`, {
          orderIds: [b.id, a.id, a.id],
        }).expect(200),
      );
      expect(body).toMatchObject({ id: second, orderCount: 2 });
      expect(await batchOf(a.id)).toBe(second);
    });

    it('moves all of them or none', async () => {
      const id = await createBatch();
      const good = await orders.priced();
      const ordered = await orders.priced({ status: 'ordered' });
      const refused = await send('post', `/${id}/orders`, {
        orderIds: [good.id, ordered.id],
      }).expect(409);
      expect((refused.body as { message: string }).message).toContain(
        ordered.orderNumber,
      );
      await send('post', `/${id}/orders`, {
        orderIds: [good.id, 999999],
      }).expect(404);
      expect(await batchOf(good.id)).toBeNull();
    });

    it('refuses a batch that is no longer open', async () => {
      const id = await createBatch();
      await send('patch', `/${id}`, { status: 'ordered' }).expect(200);
      const { id: orderId } = await orders.priced();
      await send('post', `/${id}/orders`, { orderIds: [orderId] }).expect(409);
    });

    it.each([{}, { orderIds: [] }, { orderIds: ['x'] }, { orderIds: [0] }])(
      'refuses %j',
      async (body) => {
        const id = await createBatch();
        await send('post', `/${id}/orders`, body).expect(400);
      },
    );
  });

  describe('GET /admin/batches/:id/shopping-list', () => {
    it('lists what to buy for the orders with a paid deposit', async () => {
      const batchId = await createBatch();
      const status = 'deposit_paid' as const;
      const first = await orders.priced({ batchId, status });
      await prisma.orderItem.update({
        where: { id: first.items[0].id },
        data: { quantity: 3, removedQuantity: 1 },
      });
      const second = await orders.priced({ batchId, status: 'ordered' });
      await prisma.orderItem.update({
        where: { id: second.items[1].id },
        data: { removedQuantity: 1 },
      });
      const unpaid = await orders.priced({ batchId });
      await orders.priced({ batchId, status: 'cancelled' });
      await orders.priced({ status });

      const body = await bodyOf(send('get', `/${batchId}/shopping-list`));
      const line = (
        { orderNumber }: { orderNumber: string },
        item: { sheinUrl: string; size?: string; color?: string },
        quantity: number,
        orderStatus: string,
      ) => ({
        orderNumber,
        orderStatus,
        description: null,
        sheinUrl: item.sheinUrl,
        cartUrl: null,
        size: item.size ?? null,
        color: item.color ?? null,
        quantity,
      });
      expect(body).toEqual({
        batch: { id: batchId, name: 'January' },
        items: [
          line(first, DRESS, 2, 'deposit_paid'),
          line(first, BAG, 1, 'deposit_paid'),
          line(second, DRESS, 1, 'ordered'),
        ],
        totalPieces: 4,
        ordersWithoutDeposit: [unpaid.orderNumber],
      });
    });
  });
});
