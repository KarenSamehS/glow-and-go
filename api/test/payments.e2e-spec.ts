import { mkdtempSync, readdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { DAY, orderMaker, payment, SETTINGS } from './test-orders';

const PHONE = '01012345678';
const PNG = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  Buffer.alloc(100),
]);

describe('Payments (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let adminId: number;
  let rateId: number;
  let token: string;
  let orders: ReturnType<typeof orderMaker>;
  const folder = mkdtempSync(join(tmpdir(), 'glow-payments-'));
  let visitors = 0;
  let references = 0;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('payments'));
    adminId = await createAdmin(prisma);
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
    orders = orderMaker(prisma, () => rateId);
    process.env.TRUSTED_PROXIES = '1';
    app = await startTestApp(url, { screenshotFolder: folder });
    token = await logIn(app);
  });

  afterAll(async () => {
    delete process.env.TRUSTED_PROXIES;
    await app.close();
    await prisma.$disconnect();
  });

  const newReference = () => `REF${String(++references).padStart(6, '0')}`;
  function newVisitor() {
    visitors++;
    return `10.1.${Math.floor(visitors / 250)}.${(visitors % 250) + 1}`;
  }
  type Fields = Partial<
    Record<'phone' | 'type' | 'instapayReference' | 'extra', string>
  >;
  function submit(
    { orderNumber }: { orderNumber: string },
    fields: Fields = {},
    file: Buffer | null = PNG,
    visitor = newVisitor(),
  ) {
    const post = request(app.getHttpServer())
      .post(`/api/v1/orders/${orderNumber}/payments`)
      .set('X-Forwarded-For', visitor);
    const all = {
      phone: PHONE,
      type: 'deposit',
      instapayReference: newReference(),
      ...fields,
    };
    for (const [name, value] of Object.entries(all)) {
      if (value !== undefined) void post.field(name, value);
    }
    if (file) void post.attach('screenshot', file, 'screenshot.png');
    return post;
  }
  const admin = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body = {},
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1/admin/${path}`)
      .set('Authorization', token)
      .send(body);
  const track = ({ orderNumber }: { orderNumber: string }) =>
    bodyOf(
      request(app.getHttpServer())
        .post('/api/v1/orders/track')
        .set('X-Forwarded-For', newVisitor())
        .send({ orderNumber, phone: PHONE })
        .expect(200),
    );
  const paymentsOf = (orderId: number) =>
    prisma.payment.findMany({
      where: { orderId },
      include: { history: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'asc' },
    });
  const statusOf = async (id: number) =>
    (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
  const statuses = (answers: { status: number }[]) =>
    answers.map(({ status }) => status).sort();
  const message = (response: { body: unknown }) =>
    String((response.body as { message: unknown }).message);

  /** A priced order with one payment waiting. */
  async function withPending() {
    const order = await orders.priced();
    await submit(order).expect(201);
    const [{ id }] = await paymentsOf(order.id);
    return { order, id };
  }
  /** An order at the door, with its deposit paid and 1,757 EGP to pay. */
  async function withBalanceDue() {
    const order = await orders.priced({ status: 'out_for_delivery' });
    const deposit = await prisma.payment.create({ data: payment(order.id) });
    return { order, deposit };
  }

  describe('POST /orders/:number/payments', () => {
    it('saves a deposit that waits to be checked', async () => {
      const order = await orders.priced();
      const body = await bodyOf(
        submit(order, { instapayReference: ' 1234 5678 90ab ' }).expect(201),
      );
      expect(body).toEqual({
        type: 'deposit',
        status: 'pending',
        amountEgp: '723.00',
      });
      const [saved] = await paymentsOf(order.id);
      expect(saved).toMatchObject({
        status: 'pending',
        instapayReference: '1234567890AB',
        confirmedEgp: null,
        history: [{ fromStatus: null, toStatus: 'pending', changedById: null }],
      });
      expect(String(saved.expectedEgp)).toBe('723');
      expect(readdirSync(folder)).toContain(saved.screenshotId);
      expect(await track(order)).toMatchObject({
        paymentInReview: true,
        paymentDue: null,
      });
    });

    it('asks for the balance once the order is out for delivery', async () => {
      const { order } = await withBalanceDue();
      await submit(order).expect(409);
      const body = await bodyOf(submit(order, { type: 'balance' }).expect(201));
      expect(body).toMatchObject({ type: 'balance', amountEgp: '1757.00' });
    });

    it('asks only for the rest of a deposit that is partly paid', async () => {
      const order = await orders.priced();
      await prisma.payment.create({
        data: payment(order.id, { confirmedEgp: '700' }),
      });
      const body = await bodyOf(submit(order).expect(201));
      expect(body).toMatchObject({ amountEgp: '23.00' });
    });

    it('refuses when nothing is due, and keeps no screenshot', async () => {
      const before = readdirSync(folder).length;
      for (const order of [
        await orders.requested(),
        await orders.priced({ quoteExpiresAt: new Date(Date.now() - 1000) }),
        await orders.priced({ status: 'ordered' }),
        await orders.priced({ status: 'cancelled' }),
      ]) {
        await submit(order).expect(409);
        expect(await paymentsOf(order.id)).toEqual([]);
      }
      const early = await orders.priced();
      await submit(early, { type: 'balance' }).expect(409);
      expect(readdirSync(folder)).toHaveLength(before);
    });

    it('says an expired price must be confirmed again', async () => {
      const order = await orders.priced({
        quoteExpiresAt: new Date(Date.now() - 1000),
      });
      expect(message(await submit(order))).toMatch(/expired/);
    });

    it('never says whether the order number or the phone is wrong', async () => {
      const order = await orders.priced();
      const wrongPhone = await submit(order, { phone: '01112345678' });
      const wrongNumber = await submit({ orderNumber: 'GG-222222' });
      expect(wrongPhone.status).toBe(404);
      expect(wrongPhone.body).toEqual(wrongNumber.body);
    });

    it('accepts one reference once, but again after it was rejected', async () => {
      const [first, second] = [await orders.priced(), await orders.priced()];
      const instapayReference = newReference();
      await submit(first, { instapayReference }).expect(201);
      const files = readdirSync(folder).length;
      const refused = await submit(second, {
        instapayReference: instapayReference.toLowerCase(),
      }).expect(409);
      expect(message(refused)).toMatch(/reference/);
      expect(readdirSync(folder)).toHaveLength(files);

      const [{ id }] = await paymentsOf(first.id);
      await admin('post', `payments/${id}/reject`, { note: 'x' }).expect(200);
      await submit(first, { instapayReference }).expect(201);
    });

    it('accepts one reference once when two orders send it together', async () => {
      const both = [await orders.priced(), await orders.priced()];
      const instapayReference = newReference();
      const files = readdirSync(folder).length;
      const answers = await Promise.all(
        both.map((order) => submit(order, { instapayReference })),
      );
      expect(statuses(answers)).toEqual([201, 409]);
      expect(readdirSync(folder)).toHaveLength(files + 1);
    });

    it('keeps one payment when the same one is sent several times', async () => {
      const order = await orders.priced();
      const instapayReference = newReference();
      const files = readdirSync(folder).length;
      const answers = await Promise.all(
        [1, 2, 3].map(() => submit(order, { instapayReference })),
      );
      expect(statuses(answers)).toEqual([201, 201, 201]);
      await submit(order, { instapayReference }).expect(201);
      expect(await paymentsOf(order.id)).toHaveLength(1);
      expect(readdirSync(folder)).toHaveLength(files + 1);
    });

    it('knows its own payment when it is saved just after the order is read', async () => {
      const order = await orders.priced();
      const instapayReference = newReference();
      const { payment } = app.get(PrismaService);
      const findFirst = payment.findFirst.bind(payment);
      // The first request is about to check the reference. The second one is
      // saved completely before that check runs.
      const check = jest.spyOn(payment, 'findFirst').mockImplementationOnce(((
        query: Parameters<typeof findFirst>[0],
      ) =>
        submit(order, { instapayReference })
          .expect(201)
          .then(() => findFirst(query))) as unknown as typeof findFirst);
      try {
        await submit(order, { instapayReference }).expect(201);
        expect(check).toHaveBeenCalledTimes(2);
      } finally {
        check.mockRestore();
      }
      expect(await paymentsOf(order.id)).toHaveLength(1);
    });

    it('lets one payment wait at a time', async () => {
      const order = await orders.priced();
      const answers = await Promise.all([submit(order), submit(order)]);
      expect(statuses(answers)).toEqual([201, 409]);
      expect(await paymentsOf(order.id)).toHaveLength(1);
    });

    it('never accepts a payment for a price that just changed', async () => {
      const order = await orders.priced();
      const [dress, bag] = order.items;
      const [sent, confirmed] = await Promise.all([
        submit(order),
        admin('post', `orders/${order.id}/confirm-price`, {
          items: [
            { id: dress.id, isHeavy: false },
            { id: bag.id, isHeavy: true, unitPriceEgp: '2000' },
          ],
        }),
      ]);
      expect(sent.status).toBe(201);
      expect([200, 409]).toContain(confirmed.status);
      const { depositEgp } = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      const [{ expectedEgp }] = await paymentsOf(order.id);
      expect(String(expectedEgp)).toBe(String(depositEgp));
    });

    it.each<[string, Fields, Buffer | null, number]>([
      ['no screenshot', {}, null, 400],
      ['a file that only looks like an image', {}, Buffer.from('text'), 400],
      ['a file above 5 MB', {}, Buffer.alloc(5 * 1024 * 1024 + 1), 413],
      ['no phone', { phone: undefined }, PNG, 400],
      ['an unknown type', { type: 'tip' }, PNG, 400],
      ['a blank reference', { instapayReference: ' ' }, PNG, 400],
      ['an unknown field', { extra: '1' }, PNG, 400],
    ])('refuses %s', async (_name, fields, file, expected) => {
      const order = await orders.priced();
      await submit(order, fields, file).expect(expected);
      expect(await paymentsOf(order.id)).toEqual([]);
    });

    it('accepts an image of exactly 5 MB', async () => {
      const file = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
      await submit(
        await orders.priced(),
        {},
        file.subarray(0, 5 * 1024 * 1024),
      ).expect(201);
    });

    it('limits how often one visitor can send', async () => {
      const visitor = newVisitor();
      const nobody = { orderNumber: 'GG-222222' };
      for (let i = 0; i < 10; i++) {
        await submit(nobody, {}, PNG, visitor).expect(404);
      }
      await submit(nobody, {}, PNG, visitor).expect(429);
    });
  });

  describe('POST /admin/payments/:id/confirm', () => {
    const confirm = (id: number, confirmedEgp: unknown = '723') =>
      admin('post', `payments/${id}/confirm`, { confirmedEgp });

    it('confirms a deposit and moves the order on', async () => {
      const { order, id } = await withPending();
      const body = await bodyOf(confirm(id).expect(200));
      expect(body).toMatchObject({
        id,
        status: 'confirmed',
        confirmedEgp: '723.00',
        reviewedBy: 'owner@example.com',
        order: { id: order.id, status: 'deposit_paid' },
      });
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        paidEgp: '723.00',
        balanceEgp: '1757.00',
      });
      expect(await paymentsOf(order.id)).toMatchObject([
        {
          reviewedById: adminId,
          history: [
            {},
            {
              fromStatus: 'pending',
              toStatus: 'confirmed',
              changedById: adminId,
              note: 'Received 723.00 EGP',
            },
          ],
        },
      ]);
    });

    it('waits for the rest when less than the deposit arrived', async () => {
      const { order, id } = await withPending();
      await confirm(id, '700').expect(200);
      expect(await track(order)).toMatchObject({
        status: 'quoted',
        paymentDue: { type: 'deposit', amountEgp: '23.00' },
      });
      await submit(order).expect(201);
      const [, second] = await paymentsOf(order.id);
      await confirm(second.id, '23').expect(200);
      expect(await statusOf(order.id)).toBe('deposit_paid');
    });

    it('confirms no more than the balance', async () => {
      const { order } = await withBalanceDue();
      await submit(order, { type: 'balance' }).expect(201);
      const [, { id }] = await paymentsOf(order.id);
      const refused = await confirm(id, '1757.01').expect(409);
      expect(message(refused)).toContain('1757.00');
      await confirm(id, '1757').expect(200);
      expect(await track(order)).toMatchObject({ balanceEgp: '0.00' });
      await admin('post', `orders/${order.id}/status`, {
        status: 'delivered',
      }).expect(200);
    });

    it('counts the money once when it is confirmed several times at once', async () => {
      const { order, id } = await withPending();
      const answers = await Promise.all([1, 2, 3, 4].map(() => confirm(id)));
      expect(statuses(answers)).toEqual([200, 409, 409, 409]);
      expect(await track(order)).toMatchObject({ paidEgp: '723.00' });
      const [saved] = await paymentsOf(order.id);
      expect(saved.history).toHaveLength(2);
      expect(
        await prisma.orderStatusHistory.count({
          where: { orderId: order.id, toStatus: 'deposit_paid' },
        }),
      ).toBe(1);
    });

    it('does one thing when confirm and reject arrive together', async () => {
      const { order, id } = await withPending();
      const answers = await Promise.all([
        confirm(id),
        admin('post', `payments/${id}/reject`, { note: 'Not received' }),
      ]);
      expect(statuses(answers)).toEqual([200, 409]);
      const [saved] = await paymentsOf(order.id);
      expect(saved.history).toHaveLength(2);
      expect(await statusOf(order.id)).toBe(
        saved.status === 'confirmed' ? 'deposit_paid' : 'quoted',
      );
    });

    it.each([undefined, '0', '-5', '1.234', 723, 'all'])(
      'refuses %p',
      async (amount) => {
        const { id } = await withPending();
        await admin('post', `payments/${id}/confirm`, {
          confirmedEgp: amount,
        }).expect(400);
      },
    );

    it('says when there is no such payment', async () => {
      await confirm(999999).expect(404);
    });
  });

  describe('joining the next batch once the deposit is paid', () => {
    const inDays = (days: number) => new Date(Date.now() + days * DAY);
    const createBatch = (days: number, status: 'open' | 'ordered' = 'open') =>
      prisma.batch.create({
        data: { name: 'Test', orderDate: inDays(days), status },
      });
    const newBatch = async (days = 10) => {
      const body = await bodyOf(
        admin('post', 'batches', {
          name: 'New',
          orderDate: inDays(days).toISOString().slice(0, 10),
        }).expect(201),
      );
      return body as { id: number; orderCount: number };
    };
    const batchOf = async (id: number) =>
      (await prisma.order.findUniqueOrThrow({ where: { id } })).batchId;
    const confirm = (id: number, confirmedEgp = '723') =>
      admin('post', `payments/${id}/confirm`, { confirmedEgp });

    const closeAll = () =>
      prisma.batch.updateMany({ data: { status: 'closed' } });
    beforeEach(closeAll);
    afterAll(closeAll);

    it('chooses the open batch with the nearest day that has not passed', async () => {
      await createBatch(-3);
      await createBatch(2, 'ordered');
      await createBatch(40);
      const next = await createBatch(9);
      const { order, id } = await withPending();
      await confirm(id).expect(200);
      expect(await batchOf(order.id)).toBe(next.id);
    });

    it('keeps the batch Karen already chose', async () => {
      await createBatch(5);
      const later = await createBatch(40);
      const { order, id } = await withPending();
      await prisma.order.update({
        where: { id: order.id },
        data: { batchId: later.id },
      });
      await confirm(id).expect(200);
      expect(await batchOf(order.id)).toBe(later.id);
    });

    it('waits until less than the deposit becomes the whole deposit', async () => {
      await createBatch(5);
      const { order, id } = await withPending();
      await confirm(id, '100').expect(200);
      expect(await batchOf(order.id)).toBeNull();
    });

    it('waits for the next batch to be made if there is none', async () => {
      await createBatch(-3);
      const { order, id } = await withPending();
      const unpaid = await orders.priced();
      await confirm(id).expect(200);
      expect(await batchOf(order.id)).toBeNull();
      // One that is already in the past is not the next one.
      await newBatch(-1);
      expect(await batchOf(order.id)).toBeNull();
      const made = await newBatch();
      expect(await batchOf(order.id)).toBe(made.id);
      expect(made.orderCount).toBeGreaterThan(0);
      expect(await batchOf(unpaid.id)).toBeNull();
    });

    it('also joins a batch that opens again or gets a later day', async () => {
      const passed = await createBatch(-3);
      const closed = await createBatch(5, 'ordered');
      const first = await withPending();
      await confirm(first.id).expect(200);
      await admin('patch', `batches/${closed.id}`, { notes: 'x' }).expect(200);
      expect(await batchOf(first.order.id)).toBeNull();
      await admin('patch', `batches/${closed.id}`, { status: 'open' }).expect(
        200,
      );
      expect(await batchOf(first.order.id)).toBe(closed.id);

      await closeAll();
      const second = await withPending();
      await confirm(second.id).expect(200);
      await admin('patch', `batches/${passed.id}`, {
        status: 'open',
        orderDate: inDays(4).toISOString().slice(0, 10),
      }).expect(200);
      expect(await batchOf(second.order.id)).toBe(passed.id);
    });

    it('joins one batch when the deposit is confirmed twice at once', async () => {
      const next = await createBatch(5);
      const { order, id } = await withPending();
      const answers = await Promise.all([confirm(id), confirm(id)]);
      expect(statuses(answers)).toEqual([200, 409]);
      expect(await batchOf(order.id)).toBe(next.id);
    });

    it('never misses a batch that is made at the same moment', async () => {
      const pending = [];
      for (let i = 0; i < 4; i++) pending.push(await withPending());
      const [made, ...answers] = await Promise.all([
        newBatch(),
        ...pending.map(({ id }) => confirm(id)),
      ]);
      expect(statuses(answers)).toEqual([200, 200, 200, 200]);
      for (const { order } of pending) {
        expect(await batchOf(order.id)).toBe(made.id);
      }
    });
  });

  describe('a customer who pays no deposit', () => {
    const skip = (id: number) => admin('post', `orders/${id}/skip-deposit`);
    const ask = (id: number) => admin('post', `orders/${id}/ask-deposit`);
    const move = (id: number, status: string) =>
      admin('post', `orders/${id}/status`, { status }).expect(200);

    it('moves the order on, and joins the next batch', async () => {
      const batch = await prisma.batch.create({
        data: { name: 'Next', orderDate: new Date(Date.now() + 5 * DAY) },
      });
      const order = await orders.priced();
      const body = await bodyOf(skip(order.id).expect(200));
      expect(body).toMatchObject({
        status: 'deposit_paid',
        batch: { id: batch.id },
        price: { totalEgp: '2480.00', depositEgp: '0.00' },
        paidEgp: '0.00',
        balanceEgp: '2480.00',
        history: [
          {},
          {
            fromStatus: 'quoted',
            toStatus: 'deposit_paid',
            changedBy: 'owner@example.com',
            note: 'No deposit needed',
          },
        ],
      });
      const list = await bodyOf(
        admin('get', `batches/${batch.id}/shopping-list`).expect(200),
      );
      expect(list).toMatchObject({ totalPieces: 2, ordersWithoutDeposit: [] });
      const { items } = (await bodyOf(
        admin('get', `batches/${batch.id}/profit`).expect(200),
      )) as { items: unknown[] };
      expect(items).toHaveLength(2);
      await prisma.batch.update({
        where: { id: batch.id },
        data: { status: 'closed' },
      });
    });

    it('asks the customer for everything only when the order goes out', async () => {
      const batch = await prisma.batch.create({
        data: { name: 'Next', orderDate: new Date(Date.now() + 5 * DAY) },
      });
      const order = await orders.priced();
      await skip(order.id).expect(200);
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        paymentDue: null,
        balanceEgp: '2480.00',
      });
      await submit(order).expect(409);
      await move(order.id, 'ordered');
      await move(order.id, 'arrived');
      await move(order.id, 'out_for_delivery');
      expect(await track(order)).toMatchObject({
        paymentDue: { type: 'balance', amountEgp: '2480.00' },
      });
      await submit(order, { type: 'balance' }).expect(201);
      const [{ id }] = await paymentsOf(order.id);
      await admin('post', `payments/${id}/confirm`, {
        confirmedEgp: '2480',
      }).expect(200);
      await move(order.id, 'delivered');
      await prisma.batch.update({
        where: { id: batch.id },
        data: { status: 'closed' },
      });
    });

    it('forgets a rejected deposit, which is no longer asked for', async () => {
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`, { note: 'Not found' });
      expect(await track(order)).toMatchObject({
        rejectedPayment: { type: 'deposit' },
      });
      await skip(order.id).expect(200);
      expect(await track(order)).toMatchObject({ rejectedPayment: null });
    });

    it('needs a confirmed price that has not run out', async () => {
      const requested = await orders.requested();
      expect(message(await skip(requested.id).expect(409))).toMatch(/price/);
      const expired = await orders.priced({
        quoteExpiresAt: new Date(Date.now() - 1000),
      });
      expect(message(await skip(expired.id).expect(409))).toMatch(/expired/);
      await skip(999999).expect(404);
    });

    it('refuses once money was sent', async () => {
      const { order, id } = await withPending();
      expect(message(await skip(order.id).expect(409))).toMatch(/payment/);
      await admin('post', `payments/${id}/confirm`, { confirmedEgp: '100' });
      await skip(order.id).expect(409);
      expect(await statusOf(order.id)).toBe('quoted');
    });

    it('refuses when every item was taken off', async () => {
      const order = await orders.priced({ itemsTotalEgp: '0', totalEgp: '0' });
      await skip(order.id).expect(409);
    });

    it('moves once when two clicks arrive together', async () => {
      const order = await orders.priced();
      const answers = await Promise.all([skip(order.id), skip(order.id)]);
      expect(statuses(answers)).toEqual([200, 409]);
    });

    it('can ask for the deposit after all', async () => {
      const order = await orders.priced();
      await skip(order.id).expect(200);
      const body = await bodyOf(ask(order.id).expect(200));
      expect(body).toMatchObject({
        status: 'quoted',
        price: { depositEgp: '723.00' },
      });
      expect(await track(order)).toMatchObject({
        paymentDue: { type: 'deposit', amountEgp: '723.00' },
      });
      await ask(order.id).expect(409);
    });

    it('asks again only where the deposit was skipped, before SHEIN has the order', async () => {
      const paid = await orders.priced({ status: 'deposit_paid' });
      await prisma.payment.create({ data: payment(paid.id) });
      await ask(paid.id).expect(409);
      const ordered = await orders.priced({
        status: 'ordered',
        depositEgp: '0',
      });
      await ask(ordered.id).expect(409);
    });

    it('does not ask again once a payment it had rejected counts', async () => {
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`, { note: 'Not found' });
      await skip(order.id).expect(200);
      await admin('post', `payments/${id}/reopen`).expect(200);
      await ask(order.id).expect(409);
      await admin('post', `payments/${id}/confirm`, { confirmedEgp: '723' });
      await ask(order.id).expect(409);
      expect(await track(order)).toMatchObject({
        status: 'deposit_paid',
        balanceEgp: '1757.00',
      });
    });
  });

  describe('POST /admin/payments/:id/reject', () => {
    it('rejects with a note that the customer sees', async () => {
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`).expect(400);
      const body = await bodyOf(
        admin('post', `payments/${id}/reject`, {
          note: 'The transfer did not arrive.',
        }).expect(200),
      );
      expect(body).toMatchObject({
        status: 'rejected',
        rejectNote: 'The transfer did not arrive.',
      });
      const rejected = {
        paymentInReview: false,
        rejectedPayment: {
          type: 'deposit',
          note: 'The transfer did not arrive.',
        },
        paymentDue: { type: 'deposit', amountEgp: '723.00' },
      };
      expect(await track(order)).toMatchObject(rejected);
      await submit(order).expect(201);
      expect(await track(order)).toMatchObject({ rejectedPayment: null });
    });
  });

  describe('POST /admin/payments/:id/reopen', () => {
    const reopen = (id: number, note?: string) =>
      admin('post', `payments/${id}/reopen`, { note });
    const confirm = (id: number, confirmedEgp: string) =>
      admin('post', `payments/${id}/confirm`, { confirmedEgp }).expect(200);

    it('undoes a confirmed deposit', async () => {
      const { order, id } = await withPending();
      await confirm(id, '723');
      const body = await bodyOf(reopen(id, 'Wrong order').expect(200));
      expect(body).toMatchObject({
        status: 'pending',
        confirmedEgp: null,
        reviewedAt: null,
        reviewedBy: null,
        order: { status: 'quoted' },
      });
      const [{ history }] = await paymentsOf(order.id);
      expect(history[2]).toMatchObject({
        fromStatus: 'confirmed',
        toStatus: 'pending',
        note: 'Wrong order',
      });
      await reopen(id).expect(409);
    });

    it('undoes a rejection, even after the time to pay', async () => {
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`, { note: 'x' }).expect(200);
      await prisma.order.update({
        where: { id: order.id },
        data: { quoteExpiresAt: new Date(Date.now() - DAY) },
      });
      await reopen(id).expect(200);
      await confirm(id, '723');
      expect(await statusOf(order.id)).toBe('deposit_paid');
    });

    it('keeps a deposit once SHEIN has the order', async () => {
      const { order, id } = await withPending();
      await confirm(id, '723');
      await prisma.order.update({
        where: { id: order.id },
        data: { status: 'ordered' },
      });
      await reopen(id).expect(409);
    });

    it.each(['courier', 'pickup'] as const)(
      'takes a delivered %s order back when its balance is reopened',
      async (deliveryMethod) => {
        const order = await orders.priced({
          status: 'delivered',
          deliveredAt: new Date(),
          deliveryMethod,
          address: deliveryMethod === 'pickup' ? null : 'Street',
          deliveryFeeEgp: deliveryMethod === 'pickup' ? 0 : 70,
        });
        await prisma.payment.create({ data: payment(order.id) });
        const balance = await prisma.payment.create({
          data: payment(order.id, { type: 'balance', confirmedEgp: '1757' }),
        });
        await reopen(balance.id).expect(200);
        expect(
          await prisma.order.findUniqueOrThrow({ where: { id: order.id } }),
        ).toMatchObject({
          status:
            deliveryMethod === 'pickup'
              ? 'ready_for_pickup'
              : 'out_for_delivery',
          deliveredAt: null,
        });
      },
    );

    it('refuses while another payment waits, or reuses the reference', async () => {
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`, { note: 'x' }).expect(200);
      const other = await orders.priced();
      const [{ instapayReference }] = await paymentsOf(order.id);
      await submit(other, { instapayReference }).expect(201);
      expect(message(await reopen(id).expect(409))).toMatch(/reference/);
      await submit(order).expect(201);
      expect(message(await reopen(id).expect(409))).toMatch(/waiting/);
    });

    it('refuses when the money was already sent back', async () => {
      const order = await orders.priced({ status: 'deposit_paid' });
      const { id } = await prisma.payment.create({ data: payment(order.id) });
      await prisma.refund.create({
        data: {
          orderId: order.id,
          amountEgp: '100',
          reason: 'x',
          instapayReference: newReference(),
          refundedById: adminId,
        },
      });
      await reopen(id).expect(409);
    });
  });

  describe('POST /admin/orders/:id/refunds', () => {
    const refund = (orderId: number, change = {}) =>
      admin('post', `orders/${orderId}/refunds`, {
        amountEgp: '1090',
        reason: 'The bag arrived damaged',
        instapayReference: newReference(),
        ...change,
      });
    /** A delivered, paid order whose bag (1,090 EGP) was then taken off. */
    async function owedForTheBag() {
      const order = await orders.priced({ status: 'delivered' });
      await prisma.payment.create({
        data: payment(order.id, { confirmedEgp: '2480' }),
      });
      await admin(
        'post',
        `orders/${order.id}/items/${order.items[1].id}/remove`,
        {
          removedQuantity: 1,
          reason: 'damaged',
        },
      ).expect(200);
      return order;
    }

    it('records money sent back, up to what is owed', async () => {
      const order = await owedForTheBag();
      const refused = await refund(order.id, { amountEgp: '1090.01' });
      expect(refused.status).toBe(409);
      const body = await bodyOf(
        refund(order.id, {
          amountEgp: '1000',
          orderItemId: order.items[1].id,
        }).expect(201),
      );
      expect(body).toMatchObject({
        refundedEgp: '1000.00',
        balanceEgp: '-90.00',
        refunds: [
          {
            amountEgp: '1000.00',
            reason: 'The bag arrived damaged',
            orderItemId: order.items[1].id,
            refundedBy: 'owner@example.com',
          },
        ],
      });
      await refund(order.id, { amountEgp: '91' }).expect(409);
      await refund(order.id, { amountEgp: '90' }).expect(201);
    });

    it('records one refund when it is sent several times at once', async () => {
      const order = await owedForTheBag();
      const body = { amountEgp: '500', instapayReference: newReference() };
      const answers = await Promise.all(
        [1, 2, 3].map(() => refund(order.id, body)),
      );
      expect(statuses(answers)).toEqual([201, 409, 409]);
      const different = await Promise.all(
        [1, 2].map(() => refund(order.id, { amountEgp: '590' })),
      );
      expect(statuses(different)).toEqual([201, 409]);
    });

    it('refuses when nothing is owed, or for another order’s item', async () => {
      const paid = await orders.priced({ status: 'deposit_paid' });
      await prisma.payment.create({ data: payment(paid.id) });
      await refund(paid.id, { amountEgp: '1' }).expect(409);
      const order = await owedForTheBag();
      await refund(order.id, { orderItemId: paid.items[0].id }).expect(404);
      await refund(999999).expect(404);
    });

    it.each([
      { amountEgp: '0' },
      { amountEgp: undefined },
      { reason: ' ' },
      { instapayReference: '' },
    ])('refuses %j', async (change) => {
      const order = await owedForTheBag();
      await refund(order.id, change).expect(400);
    });
  });

  describe('DELETE /admin/orders/:id', () => {
    /** An order at SHEIN with a rejected and a confirmed payment and a refund. */
    async function withEverything() {
      const batch = await prisma.batch.create({
        data: { name: 'January', orderDate: new Date('2027-01-10') },
      });
      const { order, id: rejected } = await withPending();
      await admin('post', `payments/${rejected}/reject`, { note: 'Unclear' });
      await submit(order).expect(201);
      const [, { id }] = await paymentsOf(order.id);
      await admin('post', `payments/${id}/confirm`, { confirmedEgp: '723' });
      await prisma.order.update({
        where: { id: order.id },
        data: { status: 'ordered', batchId: batch.id },
      });
      await prisma.refund.create({
        data: {
          orderId: order.id,
          orderItemId: order.items[0].id,
          amountEgp: '10',
          reason: 'Test',
          instapayReference: newReference(),
          refundedById: adminId,
        },
      });
      await prisma.emailAlert.create({
        data: { orderId: order.id, subject: 'Test', body: 'Test' },
      });
      return { order, batch };
    }
    const countAll = async () => ({
      orders: await prisma.order.count(),
      items: await prisma.orderItem.count(),
      payments: await prisma.payment.count(),
      paymentHistory: await prisma.paymentHistory.count(),
      refunds: await prisma.refund.count(),
      orderHistory: await prisma.orderStatusHistory.count(),
      alerts: await prisma.emailAlert.count(),
      screenshots: readdirSync(folder).length,
    });

    it('deletes everything about an order, and nothing about others', async () => {
      await withEverything();
      const before = await countAll();
      const { order, batch } = await withEverything();
      expect(await countAll()).not.toEqual(before);

      await admin('delete', `orders/${order.id}?evenIfPaid=true`).expect(204);
      expect(await countAll()).toEqual(before);
      await admin('get', `orders/${order.id}`).expect(404);
      expect(
        await bodyOf(admin('get', `batches/${batch.id}/profit`).expect(200)),
      ).toMatchObject({ items: [] });
    });

    it('needs no more than a yes when no money was sent', async () => {
      const requested = await orders.requested();
      await admin('delete', `orders/${requested.id}`).expect(204);

      const { order, id } = await withPending();
      await admin('post', `payments/${id}/reject`, { note: 'Unclear' });
      await admin('delete', `orders/${order.id}`).expect(204);
      await admin('delete', `orders/${order.id}`).expect(404);
    });

    it('refuses a payment that the caller may not have seen', async () => {
      const { order, id } = await withPending();
      const refuse = async () => {
        const answer = await admin('delete', `orders/${order.id}`).expect(409);
        expect(message(answer)).toContain('sent a payment');
        await admin('delete', `orders/${order.id}?evenIfPaid=false`).expect(
          409,
        );
      };
      await refuse();
      await admin('post', `payments/${id}/confirm`, { confirmedEgp: '723' });
      await refuse();
      await admin('delete', `orders/${order.id}?evenIfPaid=yes`).expect(400);
      expect(await paymentsOf(order.id)).toHaveLength(1);
    });

    it('keeps an order when a payment and the deletion meet', async () => {
      const order = await orders.priced();
      const [paid, deleted] = await Promise.all([
        submit(order),
        admin('delete', `orders/${order.id}`),
      ]);
      expect([
        [201, 409],
        [404, 204],
      ]).toContainEqual([paid.status, deleted.status]);
      expect(await prisma.order.count({ where: { id: order.id } })).toBe(
        paid.status === 201 ? 1 : 0,
      );
    });

    it('is only for the owner', async () => {
      const { id } = await orders.requested();
      await request(app.getHttpServer())
        .delete(`/api/v1/admin/orders/${id}`)
        .expect(401);
      expect(await prisma.order.count({ where: { id } })).toBe(1);
    });
  });

  describe('GET /admin/payments', () => {
    it('lists payments, pending first, and shows them on the order', async () => {
      const { order: old, id: waiting } = await withPending();
      const { order, id } = await withPending();
      await admin('post', `payments/${id}/confirm`, { confirmedEgp: '723' });

      const list = (await bodyOf(admin('get', 'payments').expect(200))) as {
        payments: { id: number; status: string }[];
        total: number;
      };
      expect(list).toMatchObject({ page: 1, pageSize: 20 });
      expect(list.total).toBe(await prisma.payment.count());
      expect(list.payments[0]).toMatchObject({
        id: waiting,
        status: 'pending',
        type: 'deposit',
        expectedEgp: '723.00',
        confirmedEgp: null,
        order: {
          id: old.id,
          orderNumber: old.orderNumber,
          contactName: 'Test Customer',
          refundedEgp: '0.00',
        },
      });

      const confirmed = (await bodyOf(
        admin('get', 'payments?status=confirmed'),
      )) as typeof list;
      expect(confirmed.payments[0].id).toBe(id);
      expect(
        confirmed.payments.every(({ status }) => status === 'confirmed'),
      ).toBe(true);
      await admin('get', 'payments?status=paid').expect(400);

      expect(await bodyOf(admin('get', `orders/${order.id}`))).toMatchObject({
        payments: [{ id, status: 'confirmed', confirmedEgp: '723.00' }],
        refunds: [],
      });
    });

    it('opens a screenshot', async () => {
      const { id } = await withPending();
      expect(await bodyOf(admin('get', `payments/${id}/screenshot`))).toEqual({
        url: `data:image/png;base64,${PNG.toString('base64')}`,
      });
      await admin('get', 'payments/999999/screenshot').expect(404);
    });
  });
});
