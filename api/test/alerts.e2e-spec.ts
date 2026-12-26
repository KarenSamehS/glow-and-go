import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AlertsService } from '../src/alerts/alerts.service';
import { type Email, EmailSender } from '../src/alerts/email-sender';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createAdmin, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';
import { orderMaker, SETTINGS } from './test-orders';

const PHONE = '01012345678';
const NAME = 'Private Name';
const MINUTE = 60 * 1000;

/** Keeps the emails instead of sending them. */
class FakeSender extends EmailSender {
  sent: Email[] = [];
  tries = 0;
  isDown = false;

  async send(email: Email): Promise<void> {
    this.tries++;
    // Long enough for a second worker to try the same email.
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (this.isDown) throw new Error('The email service is down');
    this.sent.push(email);
  }
}

describe('Email alerts (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let url: string;
  let rateId: number;
  const sender = new FakeSender();
  const start = (email: EmailSender | null) =>
    startTestApp(url, { emailSender: email });

  beforeAll(async () => {
    ({ url, prisma } = await createTestDatabase('alerts'));
    const adminId = await createAdmin(prisma);
    await prisma.setting.createMany({
      data: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    });
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
    app = await start(sender);
  });

  beforeEach(async () => {
    await app.get(AlertsService).wake();
    await prisma.emailAlert.deleteMany();
    Object.assign(sender, { sent: [], tries: 0, isDown: false });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function placeOrder(key: string = randomUUID(), server = app) {
    const response = await request(server.getHttpServer())
      .post('/api/v1/orders')
      .set('Idempotency-Key', key)
      .send({
        contactName: NAME,
        contactPhone: PHONE,
        city: 'alexandria',
        items: [
          {
            sheinUrl: 'https://ar.shein.com/dress-p-1.html',
            quantity: 2,
          },
        ],
      })
      .expect(201);
    return (response.body as { orderNumber: string }).orderNumber;
  }
  const wake = () => app.get(AlertsService).wake();
  /** Pretends the wait before the next try is over. */
  const makeDue = () =>
    prisma.emailAlert.updateMany({
      where: { sentAt: null },
      data: { nextAttemptAt: new Date(Date.now() - 1000) },
    });

  it('tells Karen about a new order once, without private details', async () => {
    const key = randomUUID();
    const orderNumber = await placeOrder(key);
    await placeOrder(key);
    await wake();
    expect(sender.sent).toHaveLength(1);
    const [email] = sender.sent;
    expect(email.subject).toBe(`New customer order ${orderNumber}`);
    expect(email.text).toContain('2 pieces');
    expect(email.text).toContain("Type SHEIN's prices");
    expect(email.text).not.toContain('EGP');
    expect(JSON.stringify(email)).not.toMatch(/Private|1012345678/);
    expect(await prisma.emailAlert.findFirst()).toMatchObject({
      attempts: 1,
      sentAt: expect.any(Date) as Date,
    });
  });

  it('goes on when an order is deleted while its email is sent', async () => {
    const send = jest.spyOn(sender, 'send').mockImplementationOnce(async () => {
      await prisma.emailAlert.deleteMany();
    });
    const readFailed = jest.spyOn(Logger.prototype, 'error');
    await placeOrder();
    await wake();
    expect(send).toHaveBeenCalledTimes(1);
    expect(readFailed).not.toHaveBeenCalled();
    send.mockRestore();
    readFailed.mockRestore();
  });

  it('asks Karen to enter the items of a cart', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Idempotency-Key', randomUUID())
      .send({
        contactName: NAME,
        contactPhone: PHONE,
        city: 'alexandria',
        cartUrl: 'https://onelink.shein.com/65/cart',
      })
      .expect(201);
    await wake();
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].text).toContain('Enter its items');
    expect(sender.sent[0].text).not.toMatch(/pieces|EGP/);
  });

  it('tells Karen about a payment to check, once', async () => {
    const order = await orderMaker(prisma, () => rateId).priced();
    const key = randomUUID();
    for (let i = 0; i < 2; i++) {
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${order.orderNumber}/payments`)
        .set('Idempotency-Key', key)
        .field('phone', PHONE)
        .field('type', 'deposit')
        .attach('screenshot', Buffer.from('89504e470d0a1a0a', 'hex'), 'a.png')
        .expect(201);
    }
    await wake();
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].subject).toBe(
      `Payment to check for ${order.orderNumber}`,
    );
    expect(sender.sent[0].text).toContain('deposit of 723.00 EGP');
  });

  describe('when the customer chooses delivery or pickup', () => {
    const arrived = () =>
      orderMaker(prisma, () => rateId).priced({
        status: 'arrived',
        deliveryMethod: null,
        address: null,
        deliveryFeeEgp: null,
        totalEgp: '2410',
      });
    const choose = (orderNumber: string, choice: object, server = app) =>
      request(server.getHttpServer())
        .post(`/api/v1/orders/${orderNumber}/delivery`)
        .send({ phone: PHONE, ...choice });
    const courier = { deliveryMethod: 'courier', address: '1 Private Street' };

    it('tells Karen about each new choice, without the address', async () => {
      const { orderNumber } = await arrived();
      await choose(orderNumber, courier).expect(200);
      await choose(orderNumber, courier).expect(200); // Nothing new.
      await choose(orderNumber, {
        ...courier,
        address: '2 Private Street',
      }).expect(200);
      await choose(orderNumber, { deliveryMethod: 'pickup' }).expect(200);
      await wake();
      expect(sender.sent.map(({ subject }) => subject)).toEqual([
        `Delivery chosen for ${orderNumber}`,
        `New delivery address for ${orderNumber}`,
        `Pickup chosen for ${orderNumber}`,
      ]);
      expect(sender.sent[0].text).toContain('70.00 EGP');
      expect(JSON.stringify(sender.sent)).not.toMatch(/Private|1012345678/);
    });

    it('says nothing about a choice that is refused', async () => {
      const { orderNumber } = await arrived();
      await choose(orderNumber, { deliveryMethod: 'courier' }).expect(400);
      expect(await prisma.emailAlert.count()).toBe(0);
    });

    it('takes the choice while email is not set up', async () => {
      const { orderNumber } = await arrived();
      const off = await start(null);
      try {
        await choose(orderNumber, courier, off).expect(200);
        expect(await prisma.emailAlert.count()).toBe(0);
      } finally {
        await off.close();
      }
    });
  });

  it('takes the order when email is down, and tries again later', async () => {
    sender.isDown = true;
    await placeOrder();
    await wake();
    const waiting = await prisma.emailAlert.findFirstOrThrow();
    expect(waiting).toMatchObject({
      attempts: 1,
      sentAt: null,
      lastError: 'The email service is down',
    });
    const wait = waiting.nextAttemptAt.getTime() - Date.now();
    expect(wait).toBeGreaterThan(0.8 * MINUTE);
    expect(wait).toBeLessThanOrEqual(MINUTE);

    sender.isDown = false;
    await wake();
    expect(sender.tries).toBe(1); // Too early.
    await makeDue();
    await wake();
    expect(sender.sent).toHaveLength(1);
  });

  it('gives up after six tries', async () => {
    sender.isDown = true;
    await placeOrder();
    for (let i = 0; i < 8; i++) {
      await wake();
      await makeDue();
    }
    expect(sender.tries).toBe(6);
  });

  it('sends each alert once when two servers find the same ones', async () => {
    const { id: orderId } = await orderMaker(prisma, () => rateId).requested();
    const other = await start(sender);
    try {
      await other.get(AlertsService).wake();
      // Many, so that both servers often read the same one before either
      // claims it.
      const subjects = Array.from({ length: 30 }, (_, i) => `Alert ${i}`);
      await prisma.emailAlert.createMany({
        data: subjects.map((subject) => ({ orderId, subject, body: 'x' })),
      });
      await Promise.all([wake(), other.get(AlertsService).wake()]);
      expect(sender.sent.map(({ subject }) => subject).sort()).toEqual(
        subjects.sort(),
      );
    } finally {
      await other.close();
    }
  });

  it('sends what was left when the server starts again', async () => {
    sender.isDown = true;
    await placeOrder();
    await wake();
    await makeDue();
    const next = new FakeSender();
    const restarted = await start(next);
    try {
      await restarted.get(AlertsService).wake();
      expect(next.sent).toHaveLength(1);
    } finally {
      await restarted.close();
    }
  });

  it('saves no alerts while email is not set up', async () => {
    const off = await start(null);
    try {
      await placeOrder(undefined, off);
      expect(await prisma.emailAlert.count()).toBe(0);
    } finally {
      await off.close();
    }
  });
});
